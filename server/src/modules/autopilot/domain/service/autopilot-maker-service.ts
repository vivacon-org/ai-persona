import type { AutopilotRun } from "@/modules/autopilot/domain/entity/autopilot-run";
import type { AutopilotRunRepo } from "@/modules/autopilot/domain/port/autopilot-run-repo";
import type { QualityChecker } from "@/modules/autopilot/domain/port/quality-checker";
import type { WatermarkCleaner } from "@/modules/autopilot/domain/port/watermark-cleaner";
import { AUTOPILOT_RULES } from "@/modules/autopilot/domain/valueobject/autopilot-rules";
import type { AutopilotSettings } from "@/modules/autopilot/domain/valueobject/autopilot-settings";
import type { QualityReport } from "@/modules/autopilot/domain/valueobject/quality-report";
import type { RunMedia } from "@/modules/autopilot/domain/valueobject/run-media";
import type { RunSlide } from "@/modules/autopilot/domain/valueobject/run-slide";
import { RunStatus } from "@/modules/autopilot/domain/valueobject/run-status";
import { RunStep } from "@/modules/autopilot/domain/valueobject/run-step";
import type { RunWatermark } from "@/modules/autopilot/domain/valueobject/run-watermark";
import type { CharacterLibraryService, CharacterRenderService } from "@/modules/character";
import type { Offer, OffersService } from "@/modules/offers";
import type { PostsService, PublishingService } from "@/modules/publishing";
import type { Clock } from "@/modules/shared/domain/port/clock";
import { quietLog, type Log } from "@/modules/shared/domain/port/logger";
import { errorMessage } from "@/modules/shared/domain/util/error-message";
import { DomainError } from "@/modules/shared/domain/valueobject/domain-error";
import { ProviderError } from "@/modules/shared/domain/valueobject/provider-error";
import { QuotaExhausted } from "@/modules/shared/domain/valueobject/quota-exhausted";
import { type Brief, type CandidatesService, type FlowResult, ResultStatus } from "@/modules/studio";
import type { RankedPost, TrendFetcher, TrendsService } from "@/modules/trends";
import type { AutopilotSettingsService } from "./autopilot-settings-service";
import { ideaNote, pictureNote } from "./idea-notes";
import { LeaseLost } from "./lease-lost";
import { RunJob } from "./run-job";
import { afterPicture, currentSlide, finishSlide, slidesAfter, takeOwn } from "./run-slides";

export type AutopilotMakerDeps = {
  autopilotRunRepo: AutopilotRunRepo;
  autopilotSettingsService: AutopilotSettingsService;
  trendsService: TrendsService;
  trendFetchService: TrendFetcher;
  candidatesService: CandidatesService;
  characterLibraryService: CharacterLibraryService;
  characterRenderService: CharacterRenderService;
  qualityChecker: QualityChecker;
  postsService: PostsService;
  publishingService: PublishingService;
  offersService: OffersService;
  /** Null where the app cannot do it: the step is left out. */
  watermarkCleaner: WatermarkCleaner | null;
  clock: Clock;
};

/** again: there is a next step now. wait: try later. done: nothing left to do. */
export type StepOutcome = "again" | "wait" | "done";

/** Makes the posts: idea, picture, watermark, quality check, clip, draft. One step at a time, each its own job. */
export class AutopilotMakerService {
  constructor(private deps: AutopilotMakerDeps) {}

  /** Every step that can be done now, one after another (the local server; a Worker queues each step). */
  async finish(runId: string, log: Log = quietLog): Promise<void> {
    while ((await this.advance(runId, log)) === "again");
  }

  /** The next step of a run. Never throws for a step that failed: the run keeps the message. */
  async advance(runId: string, log: Log = quietLog): Promise<StepOutcome> {
    const { autopilotRunRepo, autopilotSettingsService, clock } = this.deps;
    const settings: AutopilotSettings = await autopilotSettingsService.load();
    if (!settings.enabled && !(await autopilotRunRepo.find(runId))?.manual) return "done";
    const now: number = clock.now();
    const claimed: AutopilotRun | null = await autopilotRunRepo.claim(runId, now, now + AUTOPILOT_RULES.leaseMs);
    if (!claimed) return "done";
    const job: RunJob = new RunJob(claimed, autopilotRunRepo, clock);
    try {
      if (claimed.failures >= AUTOPILOT_RULES.failures)
        throw new DomainError("Stopped half way too often. Try again, or look at the app log in Settings.");
      await this.step(job, settings, log);
      await job.keep({ leaseUntil: 0, error: job.run.status === RunStatus.FAILED ? job.run.error : null });
      return job.run.status === RunStatus.PREPARING ? "again" : "done";
    } catch (error) {
      if (error instanceof LeaseLost) return "done";
      // No quota left, nothing to work from or not connected: nothing is wrong with the run, it goes on later.
      const waiting: boolean = isServiceProblem(error) && !(error instanceof ProviderError);
      const failures: number = job.run.failures + (waiting ? 0 : 1);
      const message: string =
        error instanceof QuotaExhausted ? `AI quota used up: ${error.message}` : errorMessage(error);
      const failed: boolean = failures >= AUTOPILOT_RULES.failures;
      log[waiting ? "info" : "warn"](`Autopilot (${job.run.step}): ${message}`, { run: runId });
      await job
        .keep({ failures, error: message, leaseUntil: 0, ...(failed ? { status: RunStatus.FAILED } : {}) })
        .catch(() => undefined);
      return failed ? "done" : "wait";
    }
  }

  private step(job: RunJob, settings: AutopilotSettings, log: Log): Promise<void> {
    switch (job.run.step) {
      case RunStep.TRENDS:
        return this.readTrends(job, log);
      case RunStep.IDEA:
        return this.writeIdea(job, settings, log);
      case RunStep.IMAGE:
        return this.makePicture(job);
      case RunStep.WATERMARK:
        return this.removeWatermark(job, log);
      case RunStep.CHECK:
        return this.checkPicture(job);
      case RunStep.VIDEO:
        return this.makeVideo(job);
      case RunStep.VIDEO_CHECK:
        return this.checkVideo(job);
      case RunStep.POST:
        return this.makePost(job, settings);
    }
  }

  /**
   * Reads one source, like Refresh in Trends (not the ones read a moment ago). One per step, because a Worker has little
   * time for each. A source that cannot be read stops nothing: older trends may do.
   */
  private async readTrends(job: RunJob, log: Log): Promise<void> {
    const { trendFetchService, clock } = this.deps;
    const inTime: boolean = clock.now() - job.run.createdAt < AUTOPILOT_RULES.trendsMs;
    const [next] = inTime ? await trendFetchService.fetchPlan("refresh", log) : [];
    if (next) await trendFetchService.fetchSource(next);
    else await job.keep({ step: RunStep.IDEA });
  }

  /** One idea a step. A trend with several pictures becomes a carousel, and each slide gets its own idea. */
  private async writeIdea(job: RunJob, settings: AutopilotSettings, log: Log): Promise<void> {
    const { candidatesService } = this.deps;
    if (!job.run.candidateId) {
      const trend: RankedPost = await this.bestTrend(job.run.media);
      const slides: RunSlide[] = slidesAfter(trend.media, await this.takesVideos(job.run, settings));
      await job.keep({ candidateId: (await candidatesService.pickFromPost(trend.id)).id, slides, slide: 0 });
    }
    const { slides, slide, note } = job.run;
    const current: RunSlide = currentSlide(job.run);
    const earlier: Brief[] = await this.earlierIdeas(job.run);
    try {
      await candidatesService.writePrompt(
        required(job.run.candidateId),
        ideaNote(current, { place: slide, count: slides.length, earlier }, [settings.note, note]),
        // Never a remake of someone's Reel: networks do not pay for those, and it is not ours to copy.
        { coverOnly: true, presetId: settings.presetId, mediaIndex: current.index },
      );
    } catch (error) {
      if (isServiceProblem(error)) throw error;
      if (slide === 0) await this.leaveTrend(job);
      if (slide === 0 || !isGone(error)) throw error;
      log.warn(`Autopilot (idea): slide ${slide + 1} is left out: ${errorMessage(error)}`, { run: job.run.id });
      return this.nextIdea(job, slides.toSpliced(slide, 1), slide);
    }
    await this.nextIdea(job, slides, slide + 1);
  }

  private async nextIdea(job: RunJob, slides: RunSlide[], slide: number): Promise<void> {
    await job.keep(slide < slides.length ? { slides, slide, failures: 0 } : { slides, slide: 0, step: RunStep.IMAGE });
  }

  private async earlierIdeas({ candidateId, slides, slide }: AutopilotRun): Promise<Brief[]> {
    if (slide === 0) return [];
    const ideas = await this.deps.candidatesService.ideas(required(candidateId));
    return slides.slice(0, slide).flatMap(({ index }) => ideas[index]?.brief ?? []);
  }

  /** Clips in a carousel: when the user is there to add their own, or a video AI makes them and videos are wanted. */
  private async takesVideos({ manual, media }: AutopilotRun, settings: AutopilotSettings): Promise<boolean> {
    if (manual || media === "video") return true;
    return settings.media !== "photos" && (await this.deps.characterRenderService.videoEnabled());
  }

  /** This trend does not work, for example because its picture is gone: the next try takes another one. */
  private async leaveTrend(job: RunJob): Promise<void> {
    await this.deps.candidatesService.discard(required(job.run.candidateId), { skipTrend: true });
    await job.keep({ candidateId: null, slides: [], slide: 0 });
  }

  /** The trend that grows fastest and is of the kind we make. */
  private async bestTrend(media: RunMedia): Promise<RankedPost> {
    const trends: RankedPost[] = await this.deps.trendsService.list({ maxAgeDays: AUTOPILOT_RULES.trendDays });
    const wanted: "VIDEO" | "IMAGE" = media === "video" ? "VIDEO" : "IMAGE";
    const trend: RankedPost | undefined = trends.find((post) => post.media[0]?.type === wanted);
    if (!trend)
      throw new DomainError(
        `No new ${media === "video" ? "Reel" : "photo"} in Trends to start from. Add accounts or hashtags there.`,
        "unavailable",
      );
    return trend;
  }

  private async makePicture(job: RunJob): Promise<void> {
    const { candidatesService, characterRenderService } = this.deps;
    const { candidateId, note, problems, tries, slides, slide } = job.run;
    const current: RunSlide = currentSlide(job.run);
    const video: boolean = current.media === "video";
    if (current.ownId) {
      const rest: RunSlide[] = slides.with(slide, { ...current, ownId: null });
      return job.keep({ slides: rest, ...takeOwn(current.ownId, video) });
    }
    // A first frame costs money and is of no use without the clip.
    if (video && !(await characterRenderService.videoEnabled()))
      throw new DomainError("Connect a video AI in Settings → Connections first.", "unavailable");
    const options = {
      direction: pictureNote(current, slides.length, note, problems),
      mediaIndex: current.index,
      // The same clothes, place and light in all of them: words alone do not do it.
      sameShootAs: slides.find((one) => one.media === "photo" && one.resultId)?.resultId ?? null,
    };
    const picture: FlowResult = video
      ? await candidatesService.generateFirstFrame(required(candidateId), options)
      : await candidatesService.generateImage(required(candidateId), options);
    await job.keep({ draftId: picture.id, tries: tries + 1, step: this.afterMaking(RunStep.CHECK) });
  }

  private afterMaking(check: RunStep): RunStep {
    return this.deps.watermarkCleaner ? RunStep.WATERMARK : check;
  }

  /**
   * Before the check, so that a mark does not cost points, and before a picture becomes the first frame of a clip. Only
   * the mark in the picture goes: the post still tells the network that it is made with AI.
   */
  private async removeWatermark(job: RunJob, log: Log): Promise<void> {
    const { candidatesService, watermarkCleaner } = this.deps;
    const { id, candidateId, draftId, videoId } = job.run;
    const resultId: string = required(draftId ?? videoId);
    let watermark: RunWatermark | null = watermarkCleaner && "none";
    try {
      const { file } = await candidatesService.resultOfIdea(required(candidateId), resultId);
      const clean = await watermarkCleaner?.clean(file, await candidatesService.readMedia(file));
      if (clean) {
        await candidatesService.replaceResultMedia(resultId, file, clean.bytes, clean.mime);
        watermark = "removed";
      }
    } catch (error) {
      log.warn(`Autopilot (watermark): ${errorMessage(error)}`, { run: id });
      watermark = "failed";
    }
    await job.keep({ watermark, step: draftId ? RunStep.CHECK : RunStep.VIDEO_CHECK });
  }

  /** Keeps the better picture of the old and the new one, and decides whether it is good enough. */
  private async checkPicture(job: RunJob): Promise<void> {
    const { imageId, score, problems } = job.run;
    const draftId: string = required(job.run.draftId);
    const report: QualityReport = await this.look(job.run, draftId, "photo");
    const best =
      imageId !== null && score !== null && score >= report.score
        ? { imageId, score, problems }
        : { ...report, imageId: draftId };
    await job.keep({ draftId: null, ...best, ...afterPicture(job.run, best) });
    await this.drop(best.imageId === draftId ? imageId : draftId);
  }

  private async makeVideo(job: RunJob): Promise<void> {
    const { candidateId, imageId } = job.run;
    const clip: FlowResult = await this.deps.candidatesService.generateClip(required(candidateId), required(imageId));
    await job.keep({ videoId: clip.id, step: this.afterMaking(RunStep.VIDEO_CHECK) });
  }

  /** One clip per idea: when it is not good, the user sees why and decides. */
  private async checkVideo(job: RunJob): Promise<void> {
    const { imageId } = job.run;
    const videoId: string = required(job.run.videoId);
    const { score, problems }: QualityReport = await this.look(job.run, videoId, "video");
    await job.keep(finishSlide(job.run, videoId, { score, problems }));
    await this.drop(imageId); // the first frame: a finished slide knows only its clip
  }

  private async makePost(job: RunJob, settings: AutopilotSettings): Promise<void> {
    const { candidatesService, postsService } = this.deps;
    if (!job.run.publicationId) {
      const files: string[] = job.run.slides.map(({ resultId }) => required(resultId));
      for (const file of files) await candidatesService.setResult(file, ResultStatus.GOOD);
      await job.keep({ publicationId: (await postsService.create(files, settings.platforms)).id });
    }
    const postId: string = required(job.run.publicationId);
    await this.promoteOffer(job.run.id, postId, settings.offerEvery);
    const scheduled: boolean = this.mayGoOut(job.run, settings) && (await this.schedule(job, postId));
    await job.keep({ status: scheduled ? RunStatus.APPROVED : RunStatus.REVIEW });
  }

  /** Without a look by the user: only when they turned approval off, the check passed and its time is still ahead. */
  private mayGoOut({ manual, score, slotAt }: AutopilotRun, { approval }: AutopilotSettings): boolean {
    if (manual) return false;
    const inTime: boolean = slotAt >= this.deps.clock.now() + AUTOPILOT_RULES.lateMs;
    return approval === "auto" && score !== null && score >= AUTOPILOT_RULES.passScore && inTime;
  }

  /** False when a rule of a network or of the app stops the post: the user then sees why. */
  private async schedule(job: RunJob, postId: string): Promise<boolean> {
    try {
      await this.deps.publishingService.submit(postId, "schedule", job.run.slotAt);
      return true;
    } catch (error) {
      if (!(error instanceof DomainError)) throw error;
      await job.keep({ problems: [...job.run.problems, error.message] });
      return false;
    }
  }

  /** Every n-th post promotes one of the offers visitors can open, each in its turn. */
  private async promoteOffer(runId: string, postId: string, every: number): Promise<void> {
    if (!every) return;
    const before: number = await this.deps.autopilotRunRepo.countPosts(runId);
    if ((before + 1) % every !== 0) return;
    const offers: Offer[] = (await this.deps.offersService.publicOffers()).sort(
      (a, b) => a.createdAt - b.createdAt || a.id.localeCompare(b.id),
    );
    const offer: Offer | undefined = offers[Math.floor(before / every) % Math.max(1, offers.length)];
    if (!offer) return;
    await this.deps.postsService.update(postId, { offerId: offer.id });
    await this.deps.postsService.draftCaption(postId);
  }

  private async look(run: AutopilotRun, resultId: string, kind: RunMedia): Promise<QualityReport> {
    const { candidatesService, characterLibraryService, qualityChecker } = this.deps;
    const { file, prompt } = await candidatesService.resultOfIdea(required(run.candidateId), resultId);
    return qualityChecker.check({
      kind,
      bytes: await candidatesService.readMedia(file),
      references: await characterLibraryService.references(),
      scene: prompt,
    });
  }

  /** A picture nobody will look at again must not fill the storage. */
  private async drop(resultId: string | null): Promise<void> {
    if (resultId) await this.deps.candidatesService.removeResult(resultId).catch(() => undefined);
  }
}

/** The AI could not work now, whatever it was asked. */
function isServiceProblem(error: unknown): boolean {
  return (
    error instanceof QuotaExhausted ||
    error instanceof ProviderError ||
    (error instanceof DomainError && error.code === "unavailable")
  );
}

/** What it needs no longer exists: trying again does not help. */
const isGone = (error: unknown): boolean => error instanceof DomainError && error.code === "not_found";

function required(id: string | null): string {
  if (!id) throw new DomainError("A part of this post is missing. Make another one.");
  return id;
}
