import type { AutopilotRun } from "@/modules/autopilot/domain/entity/autopilot-run";
import type { AutopilotRunRepo } from "@/modules/autopilot/domain/port/autopilot-run-repo";
import { AUTOPILOT_RULES } from "@/modules/autopilot/domain/valueobject/autopilot-rules";
import type { AutopilotSettings } from "@/modules/autopilot/domain/valueobject/autopilot-settings";
import type { RunMedia } from "@/modules/autopilot/domain/valueobject/run-media";
import { RunStatus } from "@/modules/autopilot/domain/valueobject/run-status";
import { RunStep } from "@/modules/autopilot/domain/valueobject/run-step";
import type { CharacterRenderService } from "@/modules/character";
import { type PostsService, type Publication, PublicationStatus } from "@/modules/publishing";
import { DAY, type Clock } from "@/modules/shared/domain/port/clock";
import { newId } from "@/modules/shared/domain/util/utils";
import { DomainError } from "@/modules/shared/domain/valueobject/domain-error";
import type { AutopilotSettingsService } from "./autopilot-settings-service";
import { freeSlots, nextFreeSlot } from "./slots";
import { statusAfter } from "./status-after";

export type AutopilotPlanDeps = {
  autopilotRunRepo: AutopilotRunRepo;
  autopilotSettingsService: AutopilotSettingsService;
  characterRenderService: CharacterRenderService;
  postsService: PostsService;
  clock: Clock;
};

/** Decides which posts are made for which times. Free: it calls no AI and no network. */
export class AutopilotPlanService {
  constructor(private deps: AutopilotPlanDeps) {}

  /** Brings the plan up to date and returns the runs with work to do. Safe to call as often as you like. */
  async plan(): Promise<string[]> {
    const { autopilotRunRepo, autopilotSettingsService, clock } = this.deps;
    const settings: AutopilotSettings = await autopilotSettingsService.load();
    const now: number = clock.now();
    const open: AutopilotRun[] = await autopilotRunRepo.listOpen(now - DAY);
    if (!settings.enabled && !open.length) return [];
    const posts: Publication[] = await this.deps.postsService.list();
    const taken: number[] = postTimes(posts, now);
    const runs: AutopilotRun[] = await this.moveLate(await this.followPosts(open, posts), taken, settings, now);
    if (settings.enabled) runs.push(...(await this.start(runs, taken, settings, now)));
    return runs
      .filter((run) => run.status === RunStatus.PREPARING && run.leaseUntil < now && (settings.enabled || run.manual))
      .map((run) => run.id);
  }

  /**
   * Adds one post to make right away, also while Autopilot is off. It needs no image or video AI: without one it stops
   * after the idea, and the user adds a picture or clip. timeZone: the user's, see AutopilotSettingsService.
   */
  async startNow(media: RunMedia, timeZone?: string): Promise<void> {
    const { autopilotRunRepo, autopilotSettingsService, clock } = this.deps;
    const now: number = clock.now();
    const open: AutopilotRun[] = await autopilotRunRepo.listOpen(now - DAY);
    if (open.some((run) => run.manual && run.status === RunStatus.PREPARING))
      throw new DomainError("A post is being made already.", "conflict");
    // Saved, so that the times of this post stay on the user's clock when it moves.
    const { times, timeZone: zone }: AutopilotSettings = await autopilotSettingsService.save(
      await autopilotSettingsService.load(timeZone),
    );
    const slotAt: number = nextFreeSlot(times, zone, now + AUTOPILOT_RULES.leadMs, await this.takenTimes());
    const run: AutopilotRun = { ...newRun(slotAt, media, now), manual: true, step: RunStep.TRENDS };
    if (!(await autopilotRunRepo.add(run))) throw new DomainError("A post is being made already.", "conflict");
  }

  /** When other posts go out: the planned ones, those of today, and the runs that keep their time until they are approved. */
  async takenTimes(exceptId?: string): Promise<number[]> {
    const now: number = this.deps.clock.now();
    const [runs, posts] = await Promise.all([
      this.deps.autopilotRunRepo.listOpen(now - DAY),
      this.deps.postsService.list(),
    ]);
    return [...postTimes(posts, now), ...keptTimes(runs, exceptId)];
  }

  /** Saves what the user did with the posts in Posts. Returns the runs still open. */
  private async followPosts(runs: readonly AutopilotRun[], posts: readonly Publication[]): Promise<AutopilotRun[]> {
    const open: AutopilotRun[] = [];
    for (const run of runs) {
      const status: RunStatus = statusAfter(run, posts);
      const current: AutopilotRun = status === run.status ? run : await this.change(run, { status });
      if (current.status !== RunStatus.REJECTED) open.push(current);
    }
    return open;
  }

  /** Nothing goes out without approval, so a post that was not approved in time gets the next free time. */
  private async moveLate(
    runs: readonly AutopilotRun[],
    posts: readonly number[],
    { times, timeZone }: AutopilotSettings,
    now: number,
  ): Promise<AutopilotRun[]> {
    const current: AutopilotRun[] = [...runs];
    for (const [index, run] of runs.entries()) {
      const late: boolean = run.status !== RunStatus.APPROVED && run.slotAt < now + AUTOPILOT_RULES.lateMs;
      if (!late || run.leaseUntil >= now) continue;
      const taken: number[] = [...posts, ...keptTimes(current, run.id)];
      const slotAt: number = nextFreeSlot(times, timeZone, now + AUTOPILOT_RULES.leadMs, taken);
      current[index] = await this.change(run, { slotAt });
    }
    return current;
  }

  /** Fills the times that are still free: what the user planned comes first. */
  private async start(
    runs: readonly AutopilotRun[],
    posts: readonly number[],
    { times, timeZone, media }: AutopilotSettings,
    now: number,
  ): Promise<AutopilotRun[]> {
    const { autopilotRunRepo, characterRenderService } = this.deps;
    const free: number[] = freeSlots(times, timeZone, now + AUTOPILOT_RULES.leadMs, now + AUTOPILOT_RULES.aheadMs, [
      ...posts,
      ...keptTimes(runs),
    ]);
    if (!free.length || !(await characterRenderService.enabled())) return [];
    const videos: boolean = media !== "photos" && (await characterRenderService.videoEnabled());
    if (media === "videos" && !videos) return [];
    const room: number =
      times.length * AUTOPILOT_RULES.startsPerSlot - (await autopilotRunRepo.startedSince(now - DAY));
    let last: RunMedia | null = media === "both" ? await autopilotRunRepo.lastMedia() : null;
    const started: AutopilotRun[] = [];
    for (const slotAt of free.slice(0, Math.max(0, room))) {
      const kind: RunMedia = !videos ? "photo" : media === "videos" || last !== "video" ? "video" : "photo";
      const run: AutopilotRun = newRun(slotAt, kind, now);
      if (!(await autopilotRunRepo.add(run))) continue;
      started.push(run);
      last = kind;
    }
    return started;
  }

  /** Changes a run nobody else changed meanwhile; otherwise it stays as it is until the next plan. */
  private async change(run: AutopilotRun, patch: Partial<AutopilotRun>): Promise<AutopilotRun> {
    const next: AutopilotRun = { ...run, ...patch, updatedAt: this.deps.clock.now() };
    return (await this.deps.autopilotRunRepo.save(run, next)) ? next : run;
  }
}

/** When the planned posts go out, and when those of the last day did. */
function postTimes(posts: readonly Publication[], now: number): number[] {
  return posts.flatMap(({ status, scheduledAt, publishedAt }) => {
    if (status === PublicationStatus.SCHEDULED || status === PublicationStatus.PUBLISHING)
      return scheduledAt ? [scheduledAt] : [];
    return status === PublicationStatus.PUBLISHED && publishedAt && publishedAt >= now - DAY ? [publishedAt] : [];
  });
}

/** The times of runs without a planned post yet; an approved one counts with its post. */
function keptTimes(runs: readonly AutopilotRun[], exceptId?: string): number[] {
  return runs.filter((run) => run.id !== exceptId && run.status !== RunStatus.APPROVED).map((run) => run.slotAt);
}

function newRun(slotAt: number, media: RunMedia, now: number): AutopilotRun {
  return {
    id: newId(),
    slotAt,
    media,
    status: RunStatus.PREPARING,
    step: RunStep.IDEA,
    candidateId: null,
    slides: [],
    slide: 0,
    imageId: null,
    draftId: null,
    videoId: null,
    publicationId: null,
    tries: 0,
    failures: 0,
    score: null,
    problems: [],
    note: "",
    error: null,
    leaseUntil: 0,
    manual: false,
    watermark: null,
    createdAt: now,
    updatedAt: now,
  };
}
