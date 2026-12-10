import { DomainError, normalizeName, sourceId, type Source, type SourceKind } from "../model";
import type { Clock, PostRepo, SourceRepo } from "../ports";

/** The accounts and hashtags the app watches. */
export class SourcesService {
  constructor(
    private sources: SourceRepo,
    private posts: PostRepo,
    private clock: Clock,
  ) {}

  list() {
    return this.sources.list();
  }

  async add(kind: SourceKind, raw: string): Promise<Source> {
    const name = normalizeName(kind, raw);
    if (!name) throw new DomainError("Empty name");
    const id = sourceId(kind, name);
    const existing = await this.sources.find(id);
    if (existing) return existing;
    const source: Source = { id, kind, name, active: true, addedAt: this.clock.now(), lastFetchedAt: null, lastError: null, nextCursor: null };
    await this.sources.save(source);
    return source;
  }

  async setActive(id: string, active: boolean) {
    const s = await this.require(id);
    await this.sources.save({ ...s, active });
  }

  /** Removes the source and its posts waiting in Trends. Picked and skipped posts stay. */
  async remove(id: string) {
    await this.require(id);
    await this.sources.remove(id);
    return { removedPosts: await this.posts.clearNew(id) };
  }

  private async require(id: string) {
    const s = await this.sources.find(id);
    if (!s) throw new DomainError("Source not found", "not_found");
    return s;
  }
}


// ---------- Trends ----------
