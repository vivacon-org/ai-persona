import type { StoredFile } from "@/modules/storage/domain/valueobject/stored-file";

/** The files of one persona, and the sum over all personas of its account. */
export interface StoredFileRepo {
  /**
   * Counts a file (or its new size) unless the account would then store more than `limitBytes`: false. Checked and
   * written in one statement, so uploads at the same time cannot pass the limit together.
   */
  reserve(file: string, bytes: number, limitBytes: number, now: number): Promise<boolean>;
  forget(file: string): Promise<void>;
  usage(): Promise<{ accountBytes: number; personaBytes: number }>;
  /** Largest first. `after` is the last file of the page before. */
  list(after: { bytes: number; file: string } | null, limit: number): Promise<StoredFile[]>;
  findMany(files: readonly string[]): Promise<StoredFile[]>;
  /** Files in a folder of the store, written before a time, oldest first. */
  olderThan(folder: string, before: number, limit: number): Promise<string[]>;
  /** Removes deleted files from the count, from Studio and from the gallery, in one transaction. */
  removeMany(files: readonly string[]): Promise<void>;
}
