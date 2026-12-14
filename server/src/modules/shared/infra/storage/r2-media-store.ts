import { CloudMediaStore, contentType } from "./cloud-media-store";
import type { R2Bucket } from "./model/r2-bucket";

/** Cloudflare R2 (10 GB free; needs R2 turned on in the dashboard). */
export class R2MediaStore extends CloudMediaStore {
  constructor(
    private bucket: R2Bucket,
    publicBase: string | null,
  ) {
    super(publicBase);
  }
  async put(key: string, bytes: Uint8Array): Promise<string> {
    await this.bucket.put(key, bytes, { httpMetadata: { contentType: contentType(key) } });
    return key;
  }
  async read(key: string): Promise<Uint8Array> {
    const object: {
      body: ReadableStream;
      arrayBuffer(): Promise<ArrayBuffer>;
      httpMetadata?: { contentType?: string };
    } | null = await this.bucket.get(key);
    if (!object) throw new Error("File not found");
    return new Uint8Array(await object.arrayBuffer());
  }
  async remove(key: string): Promise<void> {
    await this.bucket.delete(key);
  }
}
