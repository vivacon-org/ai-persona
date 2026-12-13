import { DomainError } from "../../../shared/domain/valueobject/domain-error";
import { isVideoFile } from "../../../shared/domain/valueobject/media-item";
import { PublicationStatus } from "../valueobject/publication-status";
import type { PublishMode } from "../valueobject/publish-mode";
import type { PlatformResult } from "../valueobject/platform-result";
import type { Publication } from "../entity/publication";
import { quietLog, type Log } from "../../../shared/domain/port/logger";
import type { Clock } from "../../../shared/domain/port/clock";
import type { MediaStore } from "../../../shared/domain/port/media-store";
import type { PublicationRepo } from "../port/publication-repo";
import type { PublishRequest } from "../valueobject/publish-request";
import type { Publisher } from "../port/publisher";
import type { ResultRepo } from "../../../studio";
import { fullCaptionOf, mergeResults } from "./post-rules";
import type { PostLookup } from "./post-lookup";
import { publicationFormatOf } from "./publication-format-resolver";

/** Sends posts: now, scheduled (publishDue every minute), or by hand (markPosted). Retries never post twice. */
export class PublishingService {
  constructor(
    private publicationRepo: PublicationRepo,
    private resultRepo: ResultRepo,
    private mediaStore: MediaStore,
    private publishers: Publisher[],
    private clock: Clock,
    private postLookupService: PostLookup,
  ) {}

  /** now: publish at once; schedule: the scheduler publishes at scheduledAt; manual: you post by hand. */
  async submit(id: string, mode: PublishMode, scheduledAt: number | null): Promise<Publication> {
    const p = await this.postLookupService.requireEditable(id);
    if (mode !== "manual") {
      if (!p.platforms.length) throw new DomainError("Choose at least one platform");
      await this.publishRequest(p); // throws when auto-publishing is not possible here
      const errors = (await this.postLookupService.check(id)).filter((x) => x.level === "error");
      if (errors.length) throw new DomainError(errors.map((x) => x.text).join(" "));
    }
    if (mode === "schedule") {
      if (!scheduledAt || scheduledAt < this.clock.now() + 60_000) throw new DomainError("Pick a time at least 1 minute from now");
      const s: Publication = { ...p, mode, scheduledAt, status: PublicationStatus.SCHEDULED, updatedAt: this.clock.now() };
      await this.saveTransition(p, s);
      return s;
    }
    if (mode === "manual") {
      const s: Publication = { ...p, mode, scheduledAt: null, updatedAt: this.clock.now() };
      await this.saveTransition(p, s);
      return s;
    }
    return this.publish(p, mode);
  }

  /** After posting by hand: records it in History. */
  async markPosted(id: string, permalink: string | null): Promise<Publication> {
    const p = await this.postLookupService.requireEditable(id);
    const now = this.clock.now();
    const done: Publication = {
      ...p, mode: "manual", status: PublicationStatus.PUBLISHED, publishedAt: now, updatedAt: now,
      results: p.platforms.map((platform) => ({ platform, ok: true, ...(permalink ? { permalink } : {}) })),
    };
    await this.saveTransition(p, done);
    return done;
  }

  async unschedule(id: string): Promise<Publication> {
    const p = await this.postLookupService.require(id);
    if (p.status !== PublicationStatus.SCHEDULED) throw new DomainError("Not scheduled", "conflict");
    const d: Publication = { ...p, status: PublicationStatus.DRAFT, scheduledAt: null, updatedAt: this.clock.now() };
    await this.saveTransition(p, d);
    return d;
  }

  /** Unsticks stale "publishing" posts and returns IDs of scheduled posts due now. */
  async dueIds(log: Log = quietLog): Promise<string[]> {
    const now = this.clock.now();
    const all = await this.publicationRepo.list();
    // A post left in "publishing" (process stopped half way) would be stuck forever: give it back to the user.
    for (const p of all.filter((x) => x.status === PublicationStatus.PUBLISHING && now - x.updatedAt > 15 * 60_000)) {
      log.warn(`Post ${p.id} was stuck in publishing`, { publication: p.id });
      await this.publicationRepo.saveIfUnchanged(p, {
        ...p, status: PublicationStatus.FAILED, updatedAt: now,
        results: mergeResults(p.results, p.platforms.filter((pl) => !p.results.some((r) => r.platform === pl && r.ok))
          .map((platform) => ({ platform, ok: false, error: "Stopped while publishing. Check Instagram/Facebook before you retry." }))),
      });
    }
    return all.filter((p) => p.status === PublicationStatus.SCHEDULED && p.scheduledAt !== null && p.scheduledAt <= now).map((p) => p.id);
  }

  /** Publishes one scheduled post by ID (idempotent: skips if no longer scheduled). */
  async publishOne(publicationId: string, log: Log = quietLog): Promise<boolean> {
    const p = await this.publicationRepo.find(publicationId);
    if (!p || p.status !== PublicationStatus.SCHEDULED) return false;
    log.info(`Publishing scheduled post ${p.id}`, { publication: p.id });
    await this.publish(p).catch(async (e) => {
      if (e instanceof DomainError && e.code === "conflict") return;
      // Not possible at all (no public link, checks failed): mark failed so it shows up instead of retrying every minute.
      log.error(`Publish failed: ${(e as Error).message}`, { publication: p.id });
      await this.publicationRepo.saveIfUnchanged(p, {
        ...p, status: PublicationStatus.FAILED, updatedAt: this.clock.now(),
        results: mergeResults(p.results, p.platforms.filter((platform) => !p.results.some((result) => result.platform === platform && result.ok))
          .map((platform) => ({ platform, ok: false, error: (e as Error).message }))),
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
  private async publish(p: Publication, mode = p.mode): Promise<Publication> {
    const request = await this.publishRequest(p);
    const errors = (await this.postLookupService.check(p.id)).filter((x) => x.level === "error");
    if (errors.length) throw new DomainError(errors.map((x) => x.text).join(" "));
    let inProgress: Publication = { ...p, mode, status: PublicationStatus.PUBLISHING, updatedAt: this.clock.now() };
    await this.saveTransition(p, inProgress);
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
          .publish(request)
          .catch((e: Error) => ({ platform, ok: false, error: e.message })),
      );
      const checkpoint = { ...inProgress, results: [...results], updatedAt: this.clock.now() };
      await this.saveTransition(inProgress, checkpoint);
      inProgress = checkpoint;
    }
    const now = this.clock.now();
    const ok = p.platforms.every((pl) => results.some((r) => r.platform === pl && r.ok));
    const saved: Publication = { ...inProgress, results, status: ok ? PublicationStatus.PUBLISHED : PublicationStatus.FAILED, publishedAt: ok ? now : null, updatedAt: now };
    await this.saveTransition(inProgress, saved);
    return saved;
  }

  private async saveTransition(previous: Publication, next: Publication): Promise<void> {
    if (!await this.publicationRepo.saveIfUnchanged(previous, next)) throw new DomainError("This post changed or is already publishing.", "conflict");
  }

  private async publishRequest(p: Publication): Promise<PublishRequest> {
    const byId = await this.resultRepo.findMany(p.resultIds);
    const results = p.resultIds.map((id) => byId.get(id));
    const media = results.map((result): PublishRequest["media"][number] => {
      const url = result && this.mediaStore.publicUrl(result.file);
      if (!result || !url) {
        throw new DomainError(
          "Auto-publishing needs a public link to the media. Use the Cloudflare deployment or publish manually.",
          "unavailable",
        );
      }
      return { url, kind: isVideoFile(result.file) ? "video" : "image" };
    });
    return { format: publicationFormatOf(p, results.map((result) => result?.file)), media, caption: fullCaptionOf(p), altText: p.altText, locationId: p.locationId, collaborators: p.collaborators };
  }
}
