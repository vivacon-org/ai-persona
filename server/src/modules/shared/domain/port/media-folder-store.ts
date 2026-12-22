import type { MediaStore } from "./media-store";

/** The runtime's own store, for all personas. Only the platform gets this one: a persona's code sees its own files. */
export interface MediaFolderStore extends MediaStore {
  /** Deletes every file under a folder such as "results/t_abc". No error when there are none. */
  removeFolder(folder: string): Promise<void>;
}
