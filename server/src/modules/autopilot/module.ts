import type { CharacterLibraryService, CharacterRenderService } from "@/modules/character";
import type { OffersService } from "@/modules/offers";
import type { PostsService, PublishingService } from "@/modules/publishing";
import type { Clock } from "@/modules/shared/domain/port/clock";
import type { SettingsRepo } from "@/modules/shared/domain/port/settings-repo";
import type { TextAi } from "@/modules/shared/domain/port/text-ai";
import type { Database } from "@/modules/shared/infra/persistence/model/database";
import type { CandidatesService } from "@/modules/studio";
import type { TrendFetcher, TrendsService } from "@/modules/trends";
import type { AutopilotRunRepo } from "./domain/port/autopilot-run-repo";
import type { WatermarkCleaner } from "./domain/port/watermark-cleaner";
import { AutopilotMakerService } from "./domain/service/autopilot-maker-service";
import { AutopilotPlanService } from "./domain/service/autopilot-plan-service";
import { AutopilotReviewService } from "./domain/service/autopilot-review-service";
import { AutopilotSettingsService } from "./domain/service/autopilot-settings-service";
import { PostQueueService } from "./domain/service/post-queue-service";
import { TextAiQualityChecker } from "./infra/client/text-ai-quality-checker";
import { AutopilotRunRepoImpl } from "./infra/persistence/autopilot-run-repo-impl";

export type AutopilotModule = {
  autopilotSettingsService: AutopilotSettingsService;
  autopilotPlanService: AutopilotPlanService;
  autopilotMakerService: AutopilotMakerService;
  autopilotReviewService: AutopilotReviewService;
  postQueueService: PostQueueService;
  prune(before: number): Promise<void>;
};

/** What Autopilot needs from the rest of the app: it does what the user does in the other tabs. */
export type AutopilotModuleDeps = {
  database: Database;
  /** Every repository reads and writes this persona's rows only. */
  personaId: string;
  settingsRepo: SettingsRepo;
  textAi: TextAi;
  trendsService: TrendsService;
  trendFetchService: TrendFetcher;
  candidatesService: CandidatesService;
  characterLibraryService: CharacterLibraryService;
  characterRenderService: CharacterRenderService;
  postsService: PostsService;
  publishingService: PublishingService;
  offersService: OffersService;
  watermarkCleaner: WatermarkCleaner | null;
  clock: Clock;
};

/** Wires Autopilot of one persona: settings, plan, the maker and the user's decisions. */
export function buildAutopilotModule(deps: AutopilotModuleDeps): AutopilotModule {
  const { candidatesService, postsService, publishingService, clock } = deps;
  const autopilotRunRepo: AutopilotRunRepo = new AutopilotRunRepoImpl(deps.database, deps.personaId);
  const autopilotSettingsService: AutopilotSettingsService = new AutopilotSettingsService(deps.settingsRepo);
  const autopilotPlanService: AutopilotPlanService = new AutopilotPlanService({
    autopilotRunRepo,
    autopilotSettingsService,
    characterRenderService: deps.characterRenderService,
    postsService,
    clock,
  });
  return {
    autopilotSettingsService,
    autopilotPlanService,
    autopilotMakerService: new AutopilotMakerService({
      autopilotRunRepo,
      autopilotSettingsService,
      trendsService: deps.trendsService,
      trendFetchService: deps.trendFetchService,
      candidatesService,
      characterLibraryService: deps.characterLibraryService,
      characterRenderService: deps.characterRenderService,
      qualityChecker: new TextAiQualityChecker(deps.textAi),
      postsService,
      publishingService,
      offersService: deps.offersService,
      watermarkCleaner: deps.watermarkCleaner,
      clock,
    }),
    autopilotReviewService: new AutopilotReviewService({
      autopilotRunRepo,
      autopilotSettingsService,
      autopilotPlanService,
      candidatesService,
      postsService,
      publishingService,
      clock,
    }),
    postQueueService: new PostQueueService({
      autopilotSettingsService,
      autopilotPlanService,
      postsService,
      publishingService,
      clock,
    }),
    prune: (before) => autopilotRunRepo.prune(before),
  };
}
