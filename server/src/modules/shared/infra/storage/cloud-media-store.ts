import { contentTypeOf } from "@/modules/shared/domain/valueobject/media-item";
import type { MediaFolderStore } from "@/modules/shared/domain/port/media-folder-store";
import { readRemote } from "./read-remote";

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

  async fetchRemote(url: string, maxBytes?: number): Promise<Uint8Array> {
    return readRemote(await fetch(url), maxBytes);
  }
  publicUrl(key: string): string | null {
    return this.publicBase && key.startsWith("results/") ? `${this.publicBase.replace(/\/$/, "")}/${key}` : null;
  }
}
