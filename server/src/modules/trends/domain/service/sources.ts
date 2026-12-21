import { DomainError } from "@/modules/shared/domain/valueobject/domain-error";
import { normalizeName } from "@/modules/shared/domain/util/instagram-name-utils";
import { sourceId, type Source, type SourceKind } from "@/modules/trends/domain/entity/source";
import type { Clock } from "@/modules/shared/domain/port/clock";
import type { PostRepo } from "@/modules/trends/domain/port/post-repo";
import type { SourceRepo } from "@/modules/trends/domain/port/source-repo";

/** The accounts and hashtags the app watches. */
export class SourcesService {
  constructor(
    private sourceRepo: SourceRepo,
    private postRepo: PostRepo,
    private clock: Clock,
  ) {}

  list(): Promise<Source[]> {
    return this.sourceRepo.list();
  }

  async add(kind: SourceKind, raw: string): Promise<Source> {
    const name: string = normalizeName(kind, raw);
    if (!name) throw new DomainError("Empty name");
    const id: string = sourceId(kind, name);
    const existing: Source | null = await this.sourceRepo.find(id);
    if (existing) return existing;
    const source: Source = {
      id,
      kind,
      name,
      active: true,
      addedAt: this.clock.now(),
      lastFetchedAt: null,
      lastError: null,
      nextCursor: null,
    };
    await this.sourceRepo.save(source);
    return source;
  }

  async setActive(id: string, active: boolean): Promise<void> {
    const source: Source = await this.require(id);
    await this.sourceRepo.save({ ...source, active });
  }

  /** Removes the source and its posts waiting in Trends. Picked and skipped posts stay. */
  async remove(id: string): Promise<{ removedPosts: number }> {
    await this.require(id);
    await this.sourceRepo.remove(id);
    return { removedPosts: await this.postRepo.clearNew(id) };
  }

  private async require(id: string) {
    const source: Source | null = await this.sourceRepo.find(id);
    if (!source) throw new DomainError("Source not found", "not_found");
    return source;
  }
}

// ---------- Trends ----------
