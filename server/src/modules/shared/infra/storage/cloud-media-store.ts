import { contentTypeOf } from "@/modules/shared/domain/valueobject/media-item";
import type { MediaFolderStore } from "@/modules/shared/domain/port/media-folder-store";

/** Content-Type of a stored file (images and Flow videos). */
export const contentType: (key: string) => string = contentTypeOf;

/**
 * What the Cloudflare stores share: only your Flow images are kept (Instagram images are never stored), and only Flow results
 * get a public URL (served by the Worker at /pub/), so Meta can fetch them.
 */
export abstract class CloudMediaStore implements MediaFolderStore {
  constructor(private publicBase: string | null) {}

  abstract put(key: string, bytes: Uint8Array): Promise<string>;
  abstract read(key: string): Promise<Uint8Array>;
  abstract remove(key: string): Promise<void>;
  abstract removeFolder(folder: string): Promise<void>;

  async fetchRemote(url: string): Promise<Uint8Array> {
    const response: Response = await fetch(url);
    if (!response.ok) throw new Error(`Download failed: HTTP ${response.status}`);
    return new Uint8Array(await response.arrayBuffer());
  }
  publicUrl(key: string): string | null {
    return this.publicBase && key.startsWith("results/") ? `${this.publicBase.replace(/\/$/, "")}/${key}` : null;
  }
}
