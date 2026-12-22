import type { R2Bucket, R2ObjectBody } from "@cloudflare/workers-types";
import { CloudMediaStore, contentType } from "./cloud-media-store";

/** Cloudflare R2 (10 GB free; needs R2 turned on in the dashboard). */
export class R2MediaStore extends CloudMediaStore {
  constructor(
    private bucket: Pick<R2Bucket, "get" | "put" | "delete" | "list">,
    publicBase: string | null,
  ) {
    super(publicBase);
  }
  async put(key: string, bytes: Uint8Array): Promise<string> {
    await this.bucket.put(key, bytes, { httpMetadata: { contentType: contentType(key) } });
    return key;
  }
  async read(key: string): Promise<Uint8Array> {
    const object: R2ObjectBody | null = await this.bucket.get(key);
    if (!object) throw new Error("File not found");
    return new Uint8Array(await object.arrayBuffer());
  }
  async remove(key: string): Promise<void> {
    await this.bucket.delete(key);
  }
  async removeFolder(folder: string): Promise<void> {
    let cursor: string | undefined;
    do {
      const page = await this.bucket.list({ prefix: `${folder}/`, ...(cursor ? { cursor } : {}) });
      if (page.objects.length) await this.bucket.delete(page.objects.map((object) => object.key));
      cursor = page.truncated ? page.cursor : undefined;
    } while (cursor);
  }
}
