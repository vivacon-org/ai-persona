export interface MediaStore {
  put(key: string, bytes: Uint8Array): Promise<string>;
  read(key: string): Promise<Uint8Array>;
  /** Reads a remote file without storing it. Throws when it is over `maxBytes`. */
  fetchRemote(url: string, maxBytes?: number): Promise<Uint8Array>;
  /** A URL Meta can fetch, or null when the store is not public (local Mac). */
  publicUrl(key: string): string | null;
  /** Deletes a stored file. No error when it is already gone. */
  remove(key: string): Promise<void>;
  /** Throws when the account's storage is already full, before work whose result could not be saved. Not every store has a limit. */
  requireRoom?(): Promise<void>;
}
