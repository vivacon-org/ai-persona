export type StoredFile = {
  file: string;
  bytes: number;
  createdAt: number;
  source: "studio" | "gallery" | "temporary";
  discarded: boolean;
  reference: boolean;
  /** "waiting": a post that is not published yet needs it, so it cannot be deleted. */
  post: "waiting" | "published" | null;
};

export type StorageView = {
  /** All personas of the account together. */
  usedBytes: number;
  personaBytes: number;
  limitBytes: number;
  files: StoredFile[];
  next: string | null;
};
