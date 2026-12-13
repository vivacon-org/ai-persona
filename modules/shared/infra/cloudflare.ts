import { contentTypeOf } from "../domain/media";
import type { MediaStore } from "../domain/media";
import type { Sql } from "./sqlite";

// Minimal shapes of the Cloudflare bindings we use (no extra type package needed).
export interface D1Database {
  prepare(sql: string): { bind(...v: unknown[]): D1Statement } & D1Statement;
  exec(sql: string): Promise<unknown>;
  batch(statements: D1Statement[]): Promise<unknown[]>;
}
interface D1Statement {
  all<T = Record<string, unknown>>(): Promise<{ results: T[] }>;
  first<T = Record<string, unknown>>(): Promise<T | null>;
  run(): Promise<unknown>;
}
export interface R2Bucket {
  get(key: string): Promise<{ body: ReadableStream; arrayBuffer(): Promise<ArrayBuffer>; httpMetadata?: { contentType?: string } } | null>;
  put(key: string, value: ArrayBuffer | Uint8Array, options?: { httpMetadata?: { contentType?: string } }): Promise<unknown>;
  delete(key: string): Promise<void>;
}

/** Cloudflare D1: same SQL as the Mac. */
export class D1Sql implements Sql {
  constructor(private db: D1Database) {}
  private stmt(sql: string, params: unknown[]) {
    const s = this.db.prepare(sql);
    return params.length ? s.bind(...params.map((p) => (p === undefined ? null : p))) : s;
  }
  async all(sql: string, ...params: unknown[]) {
    return (await this.stmt(sql, params).all()).results;
  }
  async get(sql: string, ...params: unknown[]) {
    return (await this.stmt(sql, params).first()) ?? undefined;
  }
  async run(sql: string, ...params: unknown[]) {
    await this.stmt(sql, params).run();
  }
  async exec(sql: string) {
    await this.db.prepare(sql).run();
  }
  async batch(statements: { sql: string; params?: unknown[] }[]) {
    if (!statements.length) return;
    await this.db.batch(statements.map((s) => this.stmt(s.sql, s.params ?? [])));
  }
}

/** Content-Type of a stored file (images and Flow videos). */
export const contentType = contentTypeOf;

export interface KVNamespace {
  get(key: string, type: "arrayBuffer"): Promise<ArrayBuffer | null>;
  put(key: string, value: ArrayBuffer | Uint8Array): Promise<void>;
  delete(key: string): Promise<void>;
}

/**
 * What the Cloudflare stores share: only your Flow images are kept (Instagram images are never stored), and only Flow results
 * get a public URL (served by the Worker at /pub/), so Meta can fetch them.
 */
abstract class CloudMediaStore implements MediaStore {
  constructor(private publicBase: string | null) {}

  abstract put(key: string, bytes: Uint8Array): Promise<string>;
  abstract read(key: string): Promise<Uint8Array>;
  abstract remove(key: string): Promise<void>;

  async fetchRemote(url: string) {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`Download failed: HTTP ${res.status}`);
    return new Uint8Array(await res.arrayBuffer());
  }
  publicUrl(key: string) {
    return this.publicBase && key.startsWith("results/") ? `${this.publicBase.replace(/\/$/, "")}/${key}` : null;
  }
}

/** Cloudflare R2 (10 GB free; needs R2 turned on in the dashboard). */
export class R2MediaStore extends CloudMediaStore {
  constructor(private bucket: R2Bucket, publicBase: string | null) {
    super(publicBase);
  }
  async put(key: string, bytes: Uint8Array) {
    await this.bucket.put(key, bytes, { httpMetadata: { contentType: contentType(key) } });
    return key;
  }
  async read(key: string) {
    const obj = await this.bucket.get(key);
    if (!obj) throw new Error("File not found");
    return new Uint8Array(await obj.arrayBuffer());
  }
  async remove(key: string) {
    await this.bucket.delete(key);
  }
}

/**
 * Cloudflare Workers KV (free plan: 1 GB, 1,000 writes and 1,000 deletes a day, 25 MB per value; no card needed).
 * Small, so images live KV_MAX_AGE_DAYS (CleanupService.staleImages). A new key can take up to ~60 s to reach other
 * Cloudflare locations: publishing in the same minute as the upload may fail once and work on retry.
 */
export class KvMediaStore extends CloudMediaStore {
  static MAX_BYTES = 25 * 1024 * 1024;
  constructor(private kv: KVNamespace, publicBase: string | null) {
    super(publicBase);
  }
  async put(key: string, bytes: Uint8Array) {
    if (bytes.byteLength > KvMediaStore.MAX_BYTES) throw new Error("File too large for KV storage (25 MB at most)");
    await this.kv.put(key, bytes);
    return key;
  }
  async read(key: string) {
    const buf = await this.kv.get(key, "arrayBuffer");
    if (!buf) throw new Error("File not found");
    return new Uint8Array(buf);
  }
  async remove(key: string) {
    await this.kv.delete(key);
  }
}

/** Days a Flow image is kept when it lives in KV (1 GB): 15 images a day of 10 MB at most stay under 1 GB. */
export const KV_MAX_AGE_DAYS = 5;
