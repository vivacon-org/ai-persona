import { CloudMediaStore, contentType } from "./cloud-media-store";

export interface R2Bucket {
  get(key: string): Promise<{ body: ReadableStream; arrayBuffer(): Promise<ArrayBuffer>; httpMetadata?: { contentType?: string } } | null>;
  put(key: string, value: ArrayBuffer | Uint8Array, options?: { httpMetadata?: { contentType?: string } }): Promise<object | void | null>;
  delete(key: string): Promise<void>;
}

/** Cloudflare R2 (10 GB free; needs R2 turned on in the dashboard). */
export class R2MediaStore extends CloudMediaStore {
  constructor(private bucket: R2Bucket, publicBase: string | null) {
    super(publicBase);
  }
  async put(key: string, bytes: Uint8Array): Promise<string> {
    await this.bucket.put(key, bytes, { httpMetadata: { contentType: contentType(key) } });
    return key;
  }
  async read(key: string): Promise<Uint8Array> {
    const obj = await this.bucket.get(key);
    if (!obj) throw new Error("File not found");
    return new Uint8Array(await obj.arrayBuffer());
  }
  async remove(key: string): Promise<void> {
    await this.bucket.delete(key);
  }
}
