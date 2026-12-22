import type { KVNamespace } from "@cloudflare/workers-types";
import { CloudMediaStore } from "./cloud-media-store";

/** Days a Flow image is kept when it lives in KV (1 GB): 15 images a day of 10 MB at most stay under 1 GB. */
export const KV_MAX_AGE_DAYS = 5;

/**
 * Cloudflare Workers KV (free plan: 1 GB, 1,000 writes and 1,000 deletes a day, 25 MB per value; no card needed).
 * Small, so images live KV_MAX_AGE_DAYS (CleanupService.staleImages). A new key can take up to ~60 s to reach other
 * Cloudflare locations: publishing in the same minute as the upload may fail once and work on retry.
 */
export class KvMediaStore extends CloudMediaStore {
  static MAX_BYTES: number = 25 * 1024 * 1024;
  constructor(
    private kv: Pick<KVNamespace, "get" | "put" | "delete" | "list">,
    publicBase: string | null,
  ) {
    super(publicBase);
  }
  async put(key: string, bytes: Uint8Array): Promise<string> {
    if (bytes.byteLength > KvMediaStore.MAX_BYTES) throw new Error("File too large for KV storage (25 MB at most)");
    await this.kv.put(key, bytes);
    return key;
  }
  async read(key: string): Promise<Uint8Array> {
    const buffer: ArrayBuffer | null = await this.kv.get(key, "arrayBuffer");
    if (!buffer) throw new Error("File not found");
    return new Uint8Array(buffer);
  }
  async remove(key: string): Promise<void> {
    await this.kv.delete(key);
  }
  async removeFolder(folder: string): Promise<void> {
    let cursor: string | undefined;
    do {
      const page = await this.kv.list({ prefix: `${folder}/`, ...(cursor ? { cursor } : {}) });
      for (const { name } of page.keys) await this.kv.delete(name);
      cursor = page.list_complete ? undefined : page.cursor;
    } while (cursor);
  }
}
