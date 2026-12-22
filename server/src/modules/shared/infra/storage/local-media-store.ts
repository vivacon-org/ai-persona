import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { dirname, isAbsolute, join, normalize, relative } from "node:path";
import type { MediaFolderStore } from "@/modules/shared/domain/port/media-folder-store";

/** Files under ~/ai-persona/web-data/media. Not public, so auto-publishing is off until R2. */
export class LocalMediaStore implements MediaFolderStore {
  constructor(
    private dir: string,
    private publicBase: string | null = null,
    private http: typeof fetch = ((input, init) => fetch(input, init)) as typeof fetch,
  ) {}

  /** The file for a key, refused when it would leave the media folder (e.g. "../.env"). Works with / and \ separators. */
  path(key: string): string {
    const filePath: string = normalize(join(this.dir, key));
    const relativePath: string = relative(this.dir, filePath);
    if (!relativePath || relativePath.startsWith("..") || isAbsolute(relativePath)) throw new Error("Bad file key");
    return filePath;
  }

  async fetchRemote(url: string): Promise<Uint8Array<ArrayBuffer>> {
    const response: Response = await this.http(url);
    if (!response.ok) throw new Error(`Download failed: HTTP ${response.status}`);
    return new Uint8Array(await response.arrayBuffer());
  }

  async put(key: string, bytes: Uint8Array): Promise<string> {
    const filePath: string = this.path(key);
    await mkdir(dirname(filePath), { recursive: true });
    await writeFile(filePath, bytes);
    return key;
  }

  async read(key: string): Promise<Uint8Array<ArrayBuffer>> {
    return new Uint8Array(await readFile(this.path(key)));
  }

  publicUrl(key: string): string | null {
    return this.publicBase ? `${this.publicBase.replace(/\/$/, "")}/${key}` : null;
  }

  async remove(key: string): Promise<void> {
    await rm(this.path(key), { force: true });
  }

  async removeFolder(folder: string): Promise<void> {
    await rm(this.path(folder), { recursive: true, force: true });
  }
}
