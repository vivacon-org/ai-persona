import { DomainError, PublicationStatus, type PlatformResult, type Publication, type PublishMode } from "../model";
import { quietLog, type Log } from "../ports";
import type { Clock, MediaStore, PublicationRepo, Publisher, ResultRepo } from "../ports";
import { fullCaptionOf, mergeResults } from "./post-rules";
import type { PostLookup } from "./post-lookup";

/** Sends posts: now, scheduled (publishDue every minute), or by hand (markPosted). Retries never post twice. */
export class PublishingService {
  constructor(
    private publications: PublicationRepo,
    private results: ResultRepo,
    private files: MediaStore,
    private publishers: Publisher[],
    private clock: Clock,
    private lookup: PostLookup,
  ) {}

  /** now: publish at once; schedule: the scheduler publishes at scheduledAt; manual: you post by hand. */
  async submit(id: string, mode: PublishMode, scheduledAt: number | null): Promise<Publication> {
    const p = await this.lookup.requireEditable(id);
    if (mode !== "manual") {
      if (!p.platforms.length) throw new DomainError("Choose at least one platform");
      await this.publicUrls(p); // throws when auto-publishing is not possible here
      const errors = (await this.lookup.check(id)).filter((x) => x.level === "error");
      if (errors.length) throw new DomainError(errors.map((x) => x.text).join(" "));
    }
    if (mode === "schedule") {
      if (!scheduledAt || scheduledAt < this.clock.now() + 60_000) throw new DomainError("Pick a time at least 1 minute from now");
      const s: Publication = { ...p, mode, scheduledAt, status: PublicationStatus.SCHEDULED, updatedAt: this.clock.now() };
      await this.publications.save(s);
      return s;
    }
    if (mode === "manual") {
      const s: Publication = { ...p, mode, scheduledAt: null, updatedAt: this.clock.now() };
      await this.publications.save(s);
      return s;
    }
    return this.publish({ ...p, mode });
  }

  /** After posting by hand: records it in History. */
  async markPosted(id: string, permalink: string | null): Promise<Publication> {
    const p = await this.lookup.requireEditable(id);
    const now = this.clock.now();
    const done: Publication = {
      ...p, mode: "manual", status: PublicationStatus.PUBLISHED, publishedAt: now, updatedAt: now,
      results: p.platforms.map((platform) => ({ platform, ok: true, permalink: permalink ?? undefined })),
    };
    await this.publications.save(done);
    return done;
  }

  async unschedule(id: string): Promise<Publication> {
    const p = await this.lookup.require(id);
    if (p.status !== PublicationStatus.SCHEDULED) throw new DomainError("Not scheduled", "conflict");
    const d: Publication = { ...p, status: PublicationStatus.DRAFT, scheduledAt: null, updatedAt: this.clock.now() };
    await this.publications.save(d);
    return d;
  }

  /** Unsticks stale "publishing" posts and returns IDs of scheduled posts due now. */
  async dueIds(log: Log = quietLog): Promise<string[]> {
    const now = this.clock.now();
    const all = await this.publications.list();
    // A post left in "publishing" (process stopped half way) would be stuck forever: give it back to the user.
    for (const p of all.filter((x) => x.status === PublicationStatus.PUBLISHING && now - x.updatedAt > 15 * 60_000)) {
      log.warn(`Post ${p.id} was stuck in publishing`, { publication: p.id });
      await this.publications.save({
        ...p, status: PublicationStatus.FAILED, updatedAt: now,
        results: mergeResults(p.results, p.platforms.filter((pl) => !p.results.some((r) => r.platform === pl && r.ok))
          .map((platform) => ({ platform, ok: false, error: "Stopped while publishing. Check Instagram/Facebook before you retry." }))),
      });
    }
    return all.filter((p) => p.status === PublicationStatus.SCHEDULED && p.scheduledAt !== null && p.scheduledAt <= now).map((p) => p.id);
  }

  /** Publishes one scheduled post by ID (idempotent: skips if no longer scheduled). */
  async publishOne(publicationId: string, log: Log = quietLog): Promise<boolean> {
    const p = await this.publications.find(publicationId);
    if (!p || p.status !== PublicationStatus.SCHEDULED) return false;
    log.info(`Publishing scheduled post ${p.id}`, { publication: p.id });
    await this.publish(p).catch(async (e) => {
      // Not possible at all (no public link, checks failed): mark failed so it shows up instead of retrying every minute.
      log.error(`Publish failed: ${(e as Error).message}`, { publication: p.id });
      await this.publications.save({
        ...p, status: "failed", updatedAt: this.clock.now(),
        results: mergeResults(p.results, p.platforms.map((platform) => ({ platform, ok: false, error: (e as Error).message }))),
      });
    });
    return true;
  }

  /** Called every minute by the scheduler. */
  async publishDue(log: Log = quietLog): Promise<number> {
    const ids = await this.dueIds(log);
    for (const id of ids) await this.publishOne(id, log);
    return ids.length;
  }

  /** Publishes to the chosen platforms. On a retry, platforms that already worked are skipped (no double posts). */
  private async publish(p: Publication): Promise<Publication> {
    const urls = await this.publicUrls(p);
    const errors = (await this.lookup.check(p.id)).filter((x) => x.level === "error");
    if (errors.length) throw new DomainError(errors.map((x) => x.text).join(" "));
    await this.publications.save({ ...p, status: PublicationStatus.PUBLISHING, updatedAt: this.clock.now() });
    const done = new Set(p.results.filter((r) => r.ok).map((r) => r.platform));
    const results: PlatformResult[] = p.results.filter((r) => r.ok && p.platforms.includes(r.platform));
    for (const platform of p.platforms.filter((x) => !done.has(x))) {
      const publisher = this.publishers.find((x) => x.platform === platform);
      if (!publisher) {
        results.push({ platform, ok: false, error: "Not configured" });
        continue;
      }
      results.push(
        await publisher
          .publish({ imageUrls: urls, caption: fullCaptionOf(p), altText: p.altText, locationId: p.locationId, collaborators: p.collaborators })
          .catch((e: Error) => ({ platform, ok: false, error: e.message })),
      );
    }
    const now = this.clock.now();
    const ok = p.platforms.every((pl) => results.some((r) => r.platform === pl && r.ok));
    const saved: Publication = { ...p, results, status: ok ? PublicationStatus.PUBLISHED : PublicationStatus.FAILED, publishedAt: ok ? now : null, updatedAt: now };
    await this.publications.save(saved);
    return saved;
  }

  private async publicUrls(p: Publication): Promise<string[]> {
    const byId = await this.results.findMany(p.resultIds);
    const urls: string[] = [];
    for (const rid of p.resultIds) {
      const r = byId.get(rid);
      const url = r ? this.files.publicUrl(r.file) : null;
      if (!url) {
        throw new DomainError(
          "Auto-publishing needs a public link to the image (Cloudflare R2, coming next). For now use Manual: copy and post by hand.",
          "unavailable",
        );
      }
      urls.push(url);
    }
    return urls;
  }
}
