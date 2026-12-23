import type { Clock } from "@/modules/shared/domain/port/clock";
import type { MediaStore } from "@/modules/shared/domain/port/media-store";
import type { Database } from "@/modules/shared/infra/persistence/model/database";
import type { StoredFileRepo } from "./domain/port/stored-file-repo";
import { StorageService } from "./domain/service/storage-service";
import { MeteredMediaStore } from "./infra/metered-media-store";
import { StoredFileRepoImpl } from "./infra/persistence/stored-file-repo-impl";

export type StorageModule = {
  /** The media store every other module gets: it counts what it stores. */
  mediaStore: MediaStore;
  storageService: StorageService;
};

export type StorageModuleDeps = {
  database: Database;
  personaId: string;
  /** This persona's view of the runtime's store. */
  mediaStore: MediaStore;
  clock: Clock;
  /** The most one account may store, over all its personas. */
  limitBytes: number;
};

/** Wires the storage limit and the Storage page of one persona. */
export function buildStorageModule(deps: StorageModuleDeps): StorageModule {
  const storedFileRepo: StoredFileRepo = new StoredFileRepoImpl(deps.database, deps.personaId);
  return {
    mediaStore: new MeteredMediaStore(deps.mediaStore, storedFileRepo, deps.limitBytes, deps.clock),
    storageService: new StorageService(storedFileRepo, deps.mediaStore, deps.clock, deps.limitBytes),
  };
}
