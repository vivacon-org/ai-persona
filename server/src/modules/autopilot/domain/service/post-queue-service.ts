import { AUTOPILOT_RULES } from "@/modules/autopilot/domain/valueobject/autopilot-rules";
import type { AutopilotSettings } from "@/modules/autopilot/domain/valueobject/autopilot-settings";
import type { PostsService, Publication, PublishingService } from "@/modules/publishing";
import type { Clock } from "@/modules/shared/domain/port/clock";
import { quietLog, type Log } from "@/modules/shared/domain/port/logger";
import { errorMessage } from "@/modules/shared/domain/util/error-message";
import type { AutopilotPlanService } from "./autopilot-plan-service";
import type { AutopilotSettingsService } from "./autopilot-settings-service";
import { nextFreeSlot } from "./slots";

export type PostQueueDeps = {
  autopilotSettingsService: AutopilotSettingsService;
  autopilotPlanService: AutopilotPlanService;
  postsService: PostsService;
  publishingService: PublishingService;
  clock: Clock;
};

/** Posts from the user's own pictures and videos: each waits for a yes and then gets the next free time. */
export class PostQueueService {
  constructor(private deps: PostQueueDeps) {}

  /**
   * One post from one uploaded file, with a caption the AI writes from what is in it. The post stays when that fails:
   * the user can write the caption. Returns why it failed.
   */
  async add(resultId: string, log: Log = quietLog): Promise<{ captionError: string | null }> {
    const { autopilotSettingsService, postsService } = this.deps;
    const { platforms }: AutopilotSettings = await autopilotSettingsService.load();
    const { id }: Publication = await postsService.create([resultId], platforms);
    try {
      await postsService.draftCaption(id);
      return { captionError: null };
    } catch (error) {
      log.warn(`No caption for an added post: ${errorMessage(error)}`, { publication: id });
      return { captionError: errorMessage(error) };
    }
  }

  /** Plans the post for the next free time; days without a post come first. timeZone: see AutopilotSettingsService. */
  async approve(id: string, timeZone?: string): Promise<Publication> {
    const { autopilotSettingsService, autopilotPlanService, publishingService, clock } = this.deps;
    const settings: AutopilotSettings = await autopilotSettingsService.load(timeZone);
    const from: number = clock.now() + AUTOPILOT_RULES.lateMs;
    const taken: number[] = await autopilotPlanService.takenTimes();
    return publishingService.submit(id, "schedule", nextFreeSlot(settings.times, settings.timeZone, from, taken));
  }
}
