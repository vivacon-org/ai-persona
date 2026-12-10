import type { MediaStore } from "../domain/ports";
import type { Sql } from "./sqlite";

// Minimal shapes of the Cloudflare bindings we use (no extra type package needed).
export interface D1Database {
  prepare(sql: string): { bind(...v: unknown[]): D1Statement } & D1Statement;
  exec(sql: string): Promise<unknown>;
}
interface D1Statement {
  all<T = Record<string, any>>(): Promise<{ results: T[] }>;
  first<T = Record<string, any>>(): Promise<T | null>;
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
}

export const contentType = (key: string) =>
  key.endsWith(".png") ? "image/png" : key.endsWith(".webp") ? "image/webp" : "image/jpeg";

/** Cloudflare R2: only your Flow images (Instagram images are never stored). Only Flow results get a public URL (served by the Worker at /pub/), so Meta can fetch them. */
export class R2MediaStore implements MediaStore {
  constructor(private bucket: R2Bucket, private publicBase: string | null) {}

  async fetchRemote(url: string) {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`Download failed: HTTP ${res.status}`);
    return new Uint8Array(await res.arrayBuffer());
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
  publicUrl(key: string) {
    return this.publicBase && key.startsWith("results/") ? `${this.publicBase.replace(/\/$/, "")}/${key}` : null;
  }
  async remove(key: string) {
    await this.bucket.delete(key);
  }
}
