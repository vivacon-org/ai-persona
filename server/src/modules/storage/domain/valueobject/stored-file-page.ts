import type { StoredFile } from "./stored-file";

export type StoredFilePage = {
  files: StoredFile[];
  /** Asks for the following page; null on the last one. */
  next: string | null;
};
