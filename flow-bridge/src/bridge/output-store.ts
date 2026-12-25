import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { resolve } from "node:path";

/** Where finished pictures and videos wait until the caller gets them. */
export interface OutputStore {
  save(id: string, bytes: Uint8Array): Promise<void>;
  read(id: string): Promise<Uint8Array>;
  remove(id: string): Promise<void>;
}

/** One file per job. Ids are made by the queue, never by a caller. */
export class FolderOutputStore implements OutputStore {
  private readonly folder: string;

  constructor(folder: string) {
    this.folder = folder;
  }

  async save(id: string, bytes: Uint8Array): Promise<void> {
    await mkdir(this.folder, { recursive: true });
    await writeFile(resolve(this.folder, id), bytes);
  }

  async read(id: string): Promise<Uint8Array> {
    return new Uint8Array(await readFile(resolve(this.folder, id)));
  }

  async remove(id: string): Promise<void> {
    await rm(resolve(this.folder, id), { force: true });
  }

  /** Jobs are kept in memory only, so files of an earlier run belong to nobody. */
  async clear(): Promise<void> {
    await rm(this.folder, { recursive: true, force: true });
  }
}
