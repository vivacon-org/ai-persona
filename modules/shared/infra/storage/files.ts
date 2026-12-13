import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { dirname, isAbsolute, join, normalize, relative } from "node:path";
import type { MediaStore } from "../../domain/port/media-store";

/** Files under ~/ai-persona/web-data/media. Not public, so auto-publishing is off until R2. */
export class LocalMediaStore implements MediaStore {
  constructor(private dir: string, private publicBase: string | null = null, private http: typeof fetch = ((input, init) => fetch(input, init)) as typeof fetch) {}

  /** The file for a key, refused when it would leave the media folder (e.g. "../.env"). Works with / and \ separators. */
  path(key: string) {
    const p = normalize(join(this.dir, key));
    const rel = relative(this.dir, p);
    if (!rel || rel.startsWith("..") || isAbsolute(rel)) throw new Error("Bad file key");
    return p;
  }

  async fetchRemote(url: string) {
    const res = await this.http(url);
    if (!res.ok) throw new Error(`Download failed: HTTP ${res.status}`);
    return new Uint8Array(await res.arrayBuffer());
  }

  async put(key: string, bytes: Uint8Array) {
    const p = this.path(key);
    await mkdir(dirname(p), { recursive: true });
    await writeFile(p, bytes);
    return key;
  }

  async read(key: string) {
    return new Uint8Array(await readFile(this.path(key)));
  }

  publicUrl(key: string) {
    return this.publicBase ? `${this.publicBase.replace(/\/$/, "")}/${key}` : null;
  }

  async remove(key: string) {
    await rm(this.path(key), { force: true });
  }
}

