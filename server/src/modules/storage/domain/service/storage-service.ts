import { DAY, type Clock } from "@/modules/shared/domain/port/clock";
import type { MediaStore } from "@/modules/shared/domain/port/media-store";
import { DomainError } from "@/modules/shared/domain/valueobject/domain-error";
import type { StoredFileRepo } from "@/modules/storage/domain/port/stored-file-repo";
import type { StorageUsage } from "@/modules/storage/domain/valueobject/storage-usage";
import type { StoredFile } from "@/modules/storage/domain/valueobject/stored-file";
import type { StoredFilePage } from "@/modules/storage/domain/valueobject/stored-file-page";

/** Files on one page, and the most one request deletes. */
export const STORAGE_PAGE = 24;
/** Stills of a reference video are read right after the upload. What is left of them is deleted after this long. */
const TEMPORARY_MS: number = DAY;
const TEMPORARY_BATCH = 200;

/** What an account stores: how much, which files, and deleting them. */
export class StorageService {
  constructor(
    private storedFileRepo: StoredFileRepo,
    private mediaStore: MediaStore,
    private clock: Clock,
    private limitBytes: number,
  ) {}

  async usage(): Promise<StorageUsage> {
    const { accountBytes, personaBytes } = await this.storedFileRepo.usage();
    return { usedBytes: accountBytes, personaBytes, limitBytes: this.limitBytes };
  }

  async list(cursor: string | null): Promise<StoredFilePage> {
    const after: { bytes: number; file: string } | null = cursor ? parseCursor(cursor) : null;
    const found: StoredFile[] = await this.storedFileRepo.list(after, STORAGE_PAGE + 1);
    const files: StoredFile[] = found.slice(0, STORAGE_PAGE);
    const last: StoredFile | undefined = files.at(-1);
    return { files, next: last && found.length > STORAGE_PAGE ? `${last.bytes}:${last.file}` : null };
  }

  /** Deletes files for good, wherever they are used. A file that an unpublished post needs stays, and is counted as kept. */
  async remove(files: readonly string[]): Promise<{ deleted: number; kept: number }> {
    if (!files.length || files.length > STORAGE_PAGE)
      throw new DomainError(`Choose 1 to ${STORAGE_PAGE} files at a time`);
    const found: StoredFile[] = await this.storedFileRepo.findMany(files);
    const free: string[] = found.filter(({ post }) => post !== "waiting").map(({ file }) => file);
    return { deleted: await this.erase(free), kept: found.length - free.length };
  }

  /** Hourly: stills that no prompt picked up. */
  async pruneTemporary(): Promise<void> {
    await this.erase(await this.storedFileRepo.olderThan("frames", this.clock.now() - TEMPORARY_MS, TEMPORARY_BATCH));
  }

  /** Files first: one that could not be deleted keeps its row, so it can be deleted again. */
  private async erase(files: readonly string[]): Promise<number> {
    const results: PromiseSettledResult<void>[] = await Promise.allSettled(
      files.map((file) => this.mediaStore.remove(file)),
    );
    const gone: string[] = files.filter((_, index) => results[index]?.status === "fulfilled");
    if (gone.length) await this.storedFileRepo.removeMany(gone);
    return gone.length;
  }
}

function parseCursor(cursor: string): { bytes: number; file: string } {
  const match: RegExpExecArray | null = /^(\d{1,15}):(.{1,300})$/.exec(cursor);
  if (!match?.[1] || !match[2]) throw new DomainError("Unknown page");
  return { bytes: Number(match[1]), file: match[2] };
}
