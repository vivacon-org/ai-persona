import { CloudMediaStore } from "./cloud-media-store";

export interface KVNamespace {
  get(key: string, type: "arrayBuffer"): Promise<ArrayBuffer | null>;
  put(key: string, value: ArrayBuffer | Uint8Array): Promise<void>;
  delete(key: string): Promise<void>;
}

/** Days a Flow image is kept when it lives in KV (1 GB): 15 images a day of 10 MB at most stay under 1 GB. */
export const KV_MAX_AGE_DAYS = 5;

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
  async put(key: string, bytes: Uint8Array): Promise<string> {
    if (bytes.byteLength > KvMediaStore.MAX_BYTES) throw new Error("File too large for KV storage (25 MB at most)");
    await this.kv.put(key, bytes);
    return key;
  }
  async read(key: string): Promise<Uint8Array> {
    const buf = await this.kv.get(key, "arrayBuffer");
    if (!buf) throw new Error("File not found");
    return new Uint8Array(buf);
  }
  async remove(key: string): Promise<void> {
    await this.kv.delete(key);
  }
}
