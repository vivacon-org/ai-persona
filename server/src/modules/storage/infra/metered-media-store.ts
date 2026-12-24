import type { Clock } from "@/modules/shared/domain/port/clock";
import type { MediaStore } from "@/modules/shared/domain/port/media-store";
import { DomainError } from "@/modules/shared/domain/valueobject/domain-error";
import type { StoredFileRepo } from "@/modules/storage/domain/port/stored-file-repo";

/**
 * A persona's media store that counts every file against the storage limit of the account. Every upload and every
 * generated image is written through it, so no new feature can forget the limit.
 */
export class MeteredMediaStore implements MediaStore {
  constructor(
    private inner: MediaStore,
    private storedFileRepo: StoredFileRepo,
    private limitBytes: number,
    private clock: Clock,
  ) {}

  async put(key: string, bytes: Uint8Array): Promise<string> {
    if (!(await this.storedFileRepo.reserve(key, bytes.byteLength, this.limitBytes, this.clock.now()))) throw full();
    try {
      return await this.inner.put(key, bytes);
    } catch (error) {
      await this.storedFileRepo.forget(key).catch(() => undefined);
      throw error;
    }
  }

  async requireRoom(): Promise<void> {
    if ((await this.storedFileRepo.usage()).accountBytes >= this.limitBytes) throw full();
  }

  async remove(key: string): Promise<void> {
    await this.inner.remove(key);
    await this.storedFileRepo.forget(key);
  }

  read(key: string): Promise<Uint8Array> {
    return this.inner.read(key);
  }
  fetchRemote(url: string, maxBytes?: number): Promise<Uint8Array> {
    return this.inner.fetchRemote(url, maxBytes);
  }
  publicUrl(key: string): string | null {
    return this.inner.publicUrl(key);
  }
}

function full(): DomainError {
  return new DomainError("Your storage is full. Delete files you no longer need in Settings → Storage.", "conflict");
}
