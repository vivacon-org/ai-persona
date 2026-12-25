import { DomainError } from "@/modules/shared/domain/valueobject/domain-error";
import { UnansweredError } from "@/modules/shared/domain/valueobject/unanswered-error";
import { isVideoFile } from "@/modules/shared/domain/valueobject/media-item";
import { PublicationStatus } from "@/modules/publishing/domain/valueobject/publication-status";
import type { PublishMode } from "@/modules/publishing/domain/valueobject/publish-mode";
import type { PlatformResult } from "@/modules/publishing/domain/valueobject/platform-result";
import type { Publication } from "@/modules/publishing/domain/entity/publication";
import { quietLog, type Log } from "@/modules/shared/domain/port/logger";
import type { Clock } from "@/modules/shared/domain/port/clock";
import type { MediaStore } from "@/modules/shared/domain/port/media-store";
import type { PublicationRepo } from "@/modules/publishing/domain/port/publication-repo";
import type { PublishRequest } from "@/modules/publishing/domain/valueobject/publish-request";
import type { Publisher } from "@/modules/publishing/domain/port/publisher";
import type { ResultRepo, FlowResult } from "@/modules/studio";
import { fullCaptionOf, mergeResults } from "./post-rules";
import type { PostLookup } from "./post-lookup";
import { publicationFormatOf } from "./publication-format-resolver";
import { stalePublishingCutoff } from "@/modules/publishing/domain/valueobject/stale-publishing";
import type { Issue, Platform } from "@/modules/publishing/index";
import { errorMessage } from "@/modules/shared/domain/util/error-message";

const STOPPED: string = "Stopped while publishing. Check the networks before you retry.";
const NOT_REACHED: string = "Not posted: the app stopped before this network.";

export type PublishingServiceDeps = {
  publicationRepo: PublicationRepo;
  resultRepo: ResultRepo;
  mediaStore: MediaStore;
  publishers: readonly Publisher[];
  clock: Clock;
  postLookupService: PostLookup;
};

/**
 * Sends posts: now, scheduled (publishDue every minute), or by hand (markPosted). Retries never post twice: networks that
 * worked are skipped, and one that may have worked blocks the post until the user has looked (settle).
 */
export class PublishingService {
  private readonly publicationRepo: PublicationRepo;
  private readonly resultRepo: ResultRepo;
  private readonly mediaStore: MediaStore;
  private readonly publishers: readonly Publisher[];
  private readonly clock: Clock;
  private readonly postLookupService: PostLookup;

  constructor(deps: PublishingServiceDeps) {
    this.publicationRepo = deps.publicationRepo;
    this.resultRepo = deps.resultRepo;
    this.mediaStore = deps.mediaStore;
    this.publishers = deps.publishers;
    this.clock = deps.clock;
    this.postLookupService = deps.postLookupService;
  }

  /** now: publish at once; schedule: the scheduler publishes at scheduledAt; manual: you post by hand. */
  async submit(id: string, mode: PublishMode, scheduledAt: number | null): Promise<Publication> {
    const publication: Publication = await this.postLookupService.requireEditable(id);
    if (mode !== "manual") {
      if (!publication.platforms.length) throw new DomainError("Choose at least one platform");
      await this.publishRequest(publication); // throws when auto-publishing is not possible here
      const errors: Issue[] = (await this.postLookupService.check(id)).filter((issue) => issue.level === "error");
      if (errors.length) throw new DomainError(errors.map((issue) => issue.text).join(" "));
    }
    if (mode === "schedule") {
      if (!scheduledAt || scheduledAt < this.clock.now() + 60_000)
        throw new DomainError("Pick a time at least 1 minute from now");
      return this.saveTransition(publication, {
        ...publication,
        mode,
        scheduledAt,
        status: PublicationStatus.SCHEDULED,
        updatedAt: this.clock.now(),
      });
    }
    if (mode === "manual") {
      return this.saveTransition(publication, { ...publication, mode, scheduledAt: null, updatedAt: this.clock.now() });
    }
    return this.publish(publication, mode);
  }

  /** After posting by hand: records it in History. */
  async markPosted(id: string, permalink: string | null): Promise<Publication> {
    const publication: Publication = await this.postLookupService.requireEditable(id);
    const now: number = this.clock.now();
    return this.saveTransition(publication, {
      ...publication,
      mode: "manual",
      status: PublicationStatus.PUBLISHED,
      publishedAt: now,
      updatedAt: now,
      results: publication.platforms.map((platform) => ({ platform, ok: true, ...(permalink ? { permalink } : {}) })),
    });
  }

  /** The user looked at the network after an answer got lost: the post is online there, or it is not and can be sent again. */
  async settle(id: string, platform: Platform, online: boolean): Promise<Publication> {
    const publication: Publication = await this.postLookupService.requireEditable(id);
    if (!publication.results.some((result) => result.platform === platform && result.unconfirmed))
      throw new DomainError("There is nothing to say about this network.", "conflict");
    const results: PlatformResult[] = publication.results.map((result) => {
      if (result.platform !== platform) return result;
      return online ? { platform, ok: true } : { platform, ok: false, error: "Not posted" };
    });
    return this.saveTransition(publication, {
      ...finished(publication, results, publication.updatedAt), // it went online when it was sent, not now
      updatedAt: this.clock.now(),
    });
  }

  async unschedule(id: string): Promise<Publication> {
    const publication: Publication = await this.postLookupService.require(id);
    if (publication.status !== PublicationStatus.SCHEDULED) throw new DomainError("Not scheduled", "conflict");
    return this.saveTransition(publication, {
      ...publication,
      status: PublicationStatus.DRAFT,
      scheduledAt: null,
      updatedAt: this.clock.now(),
    });
  }

  /** Unsticks stale "publishing" posts and returns IDs of scheduled posts due now. */
  async dueIds(log: Log = quietLog): Promise<string[]> {
    const now: number = this.clock.now();
    // A post left in "publishing" (process stopped half way) would be stuck forever: give it back to the user.
    for (const publication of await this.publicationRepo.findStalePublishing(stalePublishingCutoff(now))) {
      log.warn(`Post ${publication.id} was stuck in publishing`, { publication: publication.id });
      // Results are saved network by network, so the first one without a result was being posted to.
      const open: Platform[] = publication.platforms.filter(
        (platform) => !publication.results.some((result) => result.platform === platform),
      );
      const results: PlatformResult[] = open.map((platform, index) =>
        index === 0
          ? { platform, ok: false, error: STOPPED, unconfirmed: true }
          : { platform, ok: false, error: NOT_REACHED },
      );
      await this.publicationRepo.saveIfUnchanged(
        publication,
        finished(publication, [...publication.results, ...results], now),
      );
    }
    return this.publicationRepo.dueScheduledIds(now);
  }

  /** Publishes one scheduled post by ID (idempotent: skips if no longer scheduled). */
  async publishOne(publicationId: string, log: Log = quietLog): Promise<boolean> {
    const publication: Publication | null = await this.publicationRepo.find(publicationId);
    if (!publication || publication.status !== PublicationStatus.SCHEDULED) return false;
    log.info(`Publishing scheduled post ${publication.id}`, { publication: publication.id });
    await this.publish(publication).catch(async (err) => {
      if (err instanceof DomainError && err.code === "conflict") return;
      // Not possible at all (no public link, checks failed): mark failed so it shows up instead of retrying every minute.
      log.error(`Publish failed: ${errorMessage(err)}`, { publication: publication.id });
      await this.markFailed(publication, errorMessage(err), this.clock.now());
    });
    return true;
  }

  /** Called every minute by the scheduler. */
  async publishDue(log: Log = quietLog): Promise<number> {
    const ids: string[] = await this.dueIds(log);
    for (const id of ids) await this.publishOne(id, log);
    return ids.length;
  }

  /** Publishes to the chosen platforms. On a retry, platforms that already worked are skipped (no double posts). */
  private async publish(publication: Publication, mode = publication.mode): Promise<Publication> {
    const request: PublishRequest = await this.publishRequest(publication);
    const errors: Issue[] = (await this.postLookupService.check(publication.id)).filter(
      (issue) => issue.level === "error",
    );
    if (errors.length) throw new DomainError(errors.map((issue) => issue.text).join(" "));
    // From here on a network without a result has not been posted to in this try (see dueIds).
    let results: PlatformResult[] = publication.results.filter(
      (result) => result.ok && publication.platforms.includes(result.platform),
    );
    let inProgress: Publication = await this.saveTransition(publication, {
      ...publication,
      mode,
      results,
      status: PublicationStatus.PUBLISHING,
      updatedAt: this.clock.now(),
    });
    for (const platform of publication.platforms) {
      if (results.some((result) => result.platform === platform)) continue;
      results = [...results, await this.send(platform, request)];
      inProgress = await this.saveTransition(inProgress, { ...inProgress, results, updatedAt: this.clock.now() });
    }
    return this.saveTransition(inProgress, finished(inProgress, results, this.clock.now()));
  }

  private async send(platform: Platform, request: PublishRequest): Promise<PlatformResult> {
    const publisher: Publisher | undefined = this.publishers.find((candidate) => candidate.platform === platform);
    if (!publisher) return { platform, ok: false, error: "Not configured" };
    try {
      return await publisher.publish(request);
    } catch (error) {
      const failed: PlatformResult = { platform, ok: false, error: errorMessage(error) };
      return error instanceof UnansweredError ? { ...failed, unconfirmed: true } : failed;
    }
  }

  /** Saves next if the post is unchanged since previous was read; returns it as stored (with its new version). */
  private async saveTransition(previous: Publication, next: Publication): Promise<Publication> {
    const saved: Publication | null = await this.publicationRepo.saveIfUnchanged(previous, next);
    if (!saved) throw new DomainError("This post changed or is already publishing.", "conflict");
    return saved;
  }

  /** Marks the post failed, recording error on every platform that has not succeeded yet (no-op if it changed meanwhile). */
  private async markFailed(publication: Publication, error: string, now: number): Promise<void> {
    await this.publicationRepo.saveIfUnchanged(publication, {
      ...publication,
      status: PublicationStatus.FAILED,
      updatedAt: now,
      results: mergeResults(
        publication.results,
        publication.platforms
          .filter(
            (platform) =>
              !publication.results.some((result) => result.platform === platform && (result.ok || result.unconfirmed)),
          )
          .map((platform) => ({ platform, ok: false, error })),
      ),
    });
  }

  private async publishRequest(publication: Publication): Promise<PublishRequest> {
    const byId: Map<string, FlowResult> = await this.resultRepo.findMany(publication.resultIds);
    const results: (FlowResult | undefined)[] = publication.resultIds.map((id) => byId.get(id));
    const media: PublishRequest["media"] = results.map((result): PublishRequest["media"][number] => {
      const url: string | null | undefined = result && this.mediaStore.publicUrl(result.file);
      if (!result || !url) {
        throw new DomainError(
          "Auto-publishing needs a public link to the media. Use the Cloudflare deployment or publish manually.",
          "unavailable",
        );
      }
      const { file } = result;
      return { url, kind: isVideoFile(file) ? "video" : "image", read: () => this.mediaStore.read(file) };
    });
    return {
      format: publicationFormatOf(
        publication,
        results.map((result) => result?.file),
      ),
      media,
      caption: fullCaptionOf(publication),
      altText: publication.altText,
      locationId: publication.locationId,
      collaborators: publication.collaborators,
      aiLabel: publication.aiLabel,
      paidPartnership: publication.paidPartnership,
    };
  }
}

/** Published when every chosen network has the post, else failed. */
function finished(publication: Publication, results: PlatformResult[], at: number): Publication {
  const done: boolean = publication.platforms.every((platform) =>
    results.some((result) => result.platform === platform && result.ok),
  );
  return {
    ...publication,
    results,
    status: done ? PublicationStatus.PUBLISHED : PublicationStatus.FAILED,
    publishedAt: done ? at : null,
    updatedAt: at,
  };
}
