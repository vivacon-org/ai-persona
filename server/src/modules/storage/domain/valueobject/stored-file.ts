/** One file in the media store, and what the app uses it for. */
export type StoredFile = {
  file: string;
  bytes: number;
  createdAt: number;
  /** Where it came from: Studio, the persona's gallery, or a still of a reference video that waits for its prompt. */
  source: "studio" | "gallery" | "temporary";
  /** Discarded in Studio: deleted by itself after some days. */
  discarded: boolean;
  /** Pinned in the gallery: goes to the image model with every generation. */
  reference: boolean;
  /** "waiting": a post that is not published yet needs it. */
  post: "waiting" | "published" | null;
};
