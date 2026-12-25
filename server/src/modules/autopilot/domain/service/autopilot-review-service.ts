import type { AutopilotRun } from "@/modules/autopilot/domain/entity/autopilot-run";
import type { AutopilotRunRepo } from "@/modules/autopilot/domain/port/autopilot-run-repo";
import { AUTOPILOT_RULES } from "@/modules/autopilot/domain/valueobject/autopilot-rules";
import { type AutopilotSettings, MAX_NOTE } from "@/modules/autopilot/domain/valueobject/autopilot-settings";
import type { AutopilotView } from "@/modules/autopilot/domain/valueobject/autopilot-view";
import type { RunMedia } from "@/modules/autopilot/domain/valueobject/run-media";
import type { RunSlide } from "@/modules/autopilot/domain/valueobject/run-slide";
import { RunStatus } from "@/modules/autopilot/domain/valueobject/run-status";
import { RunStep } from "@/modules/autopilot/domain/valueobject/run-step";
import type { WantedFile } from "@/modules/autopilot/domain/valueobject/wanted-file";
import type { PostsService, PublishingService } from "@/modules/publishing";
import { DAY, type Clock } from "@/modules/shared/domain/port/clock";
import { DomainError } from "@/modules/shared/domain/valueobject/domain-error";
import { isVideoFile } from "@/modules/shared/domain/valueobject/media-item";
import type { CandidatesService, FlowResult, Idea } from "@/modules/studio";
import type { AutopilotPlanService } from "./autopilot-plan-service";
import type { AutopilotSettingsService } from "./autopilot-settings-service";
import { goOnWith, newSlide, workOn } from "./run-slides";
import { nextFreeSlot } from "./slots";
import { statusAfter } from "./status-after";

/** How far back the calendar shows published posts. */
const SHOWN_DAYS: number = 60;

export type AutopilotReviewDeps = {
  autopilotRunRepo: AutopilotRunRepo;
  autopilotSettingsService: AutopilotSettingsService;
  autopilotPlanService: AutopilotPlanService;
  candidatesService: CandidatesService;
  postsService: PostsService;
  publishingService: PublishingService;
  clock: Clock;
};

/** What the user sees of Autopilot and decides: approve, make another one, reject. */
export class AutopilotReviewService {
  constructor(private deps: AutopilotReviewDeps) {}

  /** timeZone: the user's, for as long as they saved no settings. */
  async view(timeZone?: string): Promise<AutopilotView> {
    const { autopilotRunRepo, autopilotSettingsService, candidatesService, postsService, clock } = this.deps;
    const now: number = clock.now();
    const [settings, open, failed, results, posts] = await Promise.all([
      autopilotSettingsService.load(timeZone),
      autopilotRunRepo.listOpen(now),
      autopilotRunRepo.listFailed(now - 7 * DAY),
      candidatesService.listResults(),
      postsService.list(),
    ]);
    const runs: AutopilotRun[] = [...open, ...failed]
      .map((run) => ({ ...run, status: statusAfter(run, posts) }))
      .filter((run) => run.status !== RunStatus.REJECTED);
    const ideas: Map<string | null, (Idea | null)[]> = await candidatesService.ideasOf(
      runs.filter(takesMedia).flatMap(({ candidateId }) => candidateId ?? []),
    );
    const resultById: Map<string | null, FlowResult> = new Map(results.map((result) => [result.id, result]));
    const resultsOf = (ids: readonly (string | null)[]): FlowResult[] => ids.flatMap((id) => resultById.get(id) ?? []);
    return {
      settings,
      runs: runs.map((run) => ({
        ...run,
        working: run.leaseUntil > now,
        results: resultsOf(shownFiles(run)),
        publication: posts.find((post) => post.id === run.publicationId) ?? null,
        wanted: wantedFiles(run, ideas.get(run.candidateId) ?? []),
      })),
      posts: posts
        .filter((post) => !runs.some((run) => run.status !== RunStatus.APPROVED && run.publicationId === post.id))
        .filter((post) => (post.publishedAt ?? now) >= now - SHOWN_DAYS * DAY)
        .sort((a, b) => a.createdAt - b.createdAt || a.id.localeCompare(b.id))
        .map((post) => ({
          publication: post,
          results: resultsOf(post.resultIds),
        })),
    };
  }

  /** Runs that are not finished or wait for the user. */
  async unapproved(): Promise<AutopilotRun[]> {
    const runs: AutopilotRun[] = await this.deps.autopilotRunRepo.listOpen(this.deps.clock.now());
    return runs.filter((run) => run.status !== RunStatus.APPROVED);
  }

  /** Schedules the post for its planned time, or for the next free one when that has passed. */
  async approve(id: string): Promise<void> {
    const run: AutopilotRun = await this.require(id, [RunStatus.REVIEW]);
    if (!run.publicationId) throw new DomainError("This post is gone. Make another one.", "not_found");
    const slotAt: number = await this.freeSlot(run);
    await this.deps.publishingService.submit(run.publicationId, "schedule", slotAt);
    await this.change(run, { status: RunStatus.APPROVED, slotAt });
  }

  /**
   * The user's own pictures or clips of the idea, made in another app: the run goes on from there. They are the ones they
   * chose, so they take the place of what the AI made, and nothing else is made when the check does not like them.
   */
  async addMedia(id: string, resultIds: readonly string[]): Promise<void> {
    const run: AutopilotRun = await this.require(id, [RunStatus.PREPARING, RunStatus.FAILED]);
    if (!run.candidateId || !takesMedia(run)) throw new DomainError("This post does not need a file now.", "conflict");
    if (!resultIds.length) throw new DomainError("Add a picture or a video first.");
    const slides: RunSlide[] = [...run.slides];
    for (const resultId of resultIds) {
      const { file, mediaIndex } = await this.deps.candidatesService.resultOfIdea(run.candidateId, resultId);
      const media: RunMedia = isVideoFile(file) ? "video" : "photo";
      const place: number = slides.findIndex((one) => one.index === mediaIndex && !one.resultId && !one.ownId);
      const slide: RunSlide | undefined = slides[place];
      if (!slide) throw new DomainError("This post does not need a file now.", "conflict");
      // A carousel takes both, so a picture may stand where the trend has a video, and the other way round.
      if (slides.length === 1 && media !== slide.media)
        throw new DomainError(slide.media === "video" ? "This post needs a video." : "This post needs a picture.");
      slides[place] = { ...slide, ownId: resultId, media };
    }
    await this.change(run, { ...goOnWith(slides), ...(await this.goesOn(run)) });
    await this.removeFiles(workFiles(run));
  }

  /** Makes the post from the slides there are, without those that are still missing. */
  async leaveOutRest(id: string): Promise<void> {
    const run: AutopilotRun = await this.require(id, [RunStatus.PREPARING, RunStatus.FAILED]);
    const slides: RunSlide[] = run.slides.filter(({ resultId }) => resultId);
    if (!slides.length) throw new DomainError("No slide is finished yet.", "conflict");
    await this.change(run, { ...goOnWith(slides), ...(await this.goesOn(run)) });
    await this.removeFiles([...workFiles(run), ...run.slides.map(({ ownId }) => ownId)]);
  }

  /** Deletes the post, its pictures and the idea; its trend is not suggested again. Also stops one that waits. */
  async reject(id: string): Promise<void> {
    const run: AutopilotRun = await this.require(id, [RunStatus.PREPARING, RunStatus.REVIEW, RunStatus.FAILED]);
    await this.removePost(run);
    await this.removeFiles([...workFiles(run), ...run.slides.flatMap(slideFiles)]);
    if (run.candidateId)
      await this.deps.candidatesService.discard(run.candidateId, { skipTrend: true }).catch(ignoreGone);
    await this.change(run, { status: RunStatus.REJECTED });
  }

  /**
   * Starts again with the same idea and the user's wish; a run that never got an idea looks for one again. slide: only
   * this one of a carousel is made again, from 0; the others stay.
   */
  async redo(id: string, note: string, slide?: number): Promise<void> {
    const wish: string = note.trim();
    if (wish.length > MAX_NOTE) throw new DomainError(`Too long: max ${MAX_NOTE} characters`);
    const run: AutopilotRun = await this.require(id, [RunStatus.REVIEW, RunStatus.FAILED]);
    if (slide !== undefined && !run.slides[slide]) throw new DomainError("This post has no such slide.");
    const again = (_: RunSlide, place: number): boolean => slide === undefined || slide === place;
    await this.removePost(run);
    await this.removeFiles([...workFiles(run), ...run.slides.filter(again).flatMap(slideFiles)]);
    const idea: boolean = run.step === RunStep.TRENDS || run.step === RunStep.IDEA;
    await this.change(run, {
      ...(idea ? { ...workOn(run.slides, run.slide), step: RunStep.IDEA } : goOnWith(await this.reopened(run, again))),
      ...(await this.goesOn(run)),
      publicationId: null,
      note: wish,
    });
  }

  /** The slides to make again are empty, and of the kind their idea is for: the user's own file may have been another. */
  private async reopened(
    { candidateId, slides }: AutopilotRun,
    again: (slide: RunSlide, place: number) => boolean,
  ): Promise<RunSlide[]> {
    const ideas: (Idea | null)[] = candidateId ? await this.deps.candidatesService.ideas(candidateId) : [];
    return slides.map((slide, place) =>
      again(slide, place) ? newSlide(slide.index, ideas[slide.index]?.kind === "video" ? "video" : "photo") : slide,
    );
  }

  private async require(id: string, allowed: readonly RunStatus[]): Promise<AutopilotRun> {
    const run: AutopilotRun | null = await this.deps.autopilotRunRepo.find(id);
    if (!run) throw new DomainError("This post no longer exists.", "not_found");
    if (!allowed.includes(run.status)) throw new DomainError("This post was already decided on.", "conflict");
    if (run.leaseUntil > this.deps.clock.now())
      throw new DomainError("This post is being worked on. Try again in a moment.", "conflict");
    return run;
  }

  private async freeSlot(run: AutopilotRun): Promise<number> {
    const now: number = this.deps.clock.now();
    const taken: number[] = await this.deps.autopilotPlanService.takenTimes(run.id);
    if (run.slotAt >= now + AUTOPILOT_RULES.lateMs && !taken.includes(run.slotAt)) return run.slotAt;
    const { times, timeZone }: AutopilotSettings = await this.deps.autopilotSettingsService.load();
    return nextFreeSlot(times, timeZone, now + AUTOPILOT_RULES.lateMs, taken);
  }

  /** Asked for by the user, so it is made while Autopilot is off as well, for a time that is still free. */
  private async goesOn(run: AutopilotRun): Promise<Partial<AutopilotRun>> {
    const { enabled }: AutopilotSettings = await this.deps.autopilotSettingsService.load();
    return {
      status: RunStatus.PREPARING,
      manual: run.manual || !enabled,
      slotAt: await this.freeSlot(run),
      failures: 0,
      error: null,
    };
  }

  private async removePost({ publicationId }: AutopilotRun): Promise<void> {
    if (publicationId) await this.deps.postsService.remove(publicationId).catch(ignoreGone);
  }

  private async removeFiles(resultIds: readonly (string | null)[]): Promise<void> {
    for (const resultId of resultIds)
      if (resultId) await this.deps.candidatesService.removeResult(resultId).catch(ignoreGone);
  }

  private async change(run: AutopilotRun, patch: Partial<AutopilotRun>): Promise<void> {
    const next: AutopilotRun = { ...run, ...patch, updatedAt: this.deps.clock.now() };
    if (!(await this.deps.autopilotRunRepo.save(run, next)))
      throw new DomainError("This post changed meanwhile. Reload the page.", "conflict");
  }
}

/** It has an idea and needs a picture or clip of it. */
function takesMedia({ status, step, candidateId }: AutopilotRun): boolean {
  const open: boolean = status === RunStatus.PREPARING || status === RunStatus.FAILED;
  return open && candidateId !== null && (step === RunStep.IMAGE || step === RunStep.VIDEO);
}

/** What was made of the picture or clip that is worked on. */
const workFiles = ({ videoId, imageId, draftId }: AutopilotRun): (string | null)[] => [videoId, imageId, draftId];

const slideFiles = ({ resultId, ownId }: RunSlide): (string | null)[] => [resultId, ownId];

/** A slide that is not finished shows the best there is of it. */
const shownFiles = ({ slides, slide, videoId, imageId }: AutopilotRun): (string | null)[] =>
  slides.map(({ resultId, ownId }, place) => resultId ?? ownId ?? (place === slide ? (videoId ?? imageId) : null));

function wantedFiles(run: AutopilotRun, ideas: readonly (Idea | null)[]): WantedFile[] {
  if (!takesMedia(run)) return [];
  return run.slides.flatMap(({ index, media, resultId, ownId }, place) => {
    const prompt: string | undefined = ideas[index]?.prompt;
    return prompt && !resultId && !ownId ? [{ place, index, media, prompt }] : [];
  });
}

/** Already deleted by the user somewhere else: nothing left to do. */
function ignoreGone(error: unknown): void {
  if (!(error instanceof DomainError) || error.code !== "not_found") throw error;
}
