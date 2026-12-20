import {
  buildPublishingModule,
  analyticsPlatforms,
  type AnalyticsPlatform,
  AnalyticsClient,
  AnalyticsService,
  AnalyticsRepo,
  PublicationRepoImpl,
  PublicationStatus,
  type PublicationRepo,
  type PublishingModule,
} from "@/modules/publishing";
import { buildSettingsModule, SystemStatusService, type SettingsModule } from "@/modules/settings";
import { DAY, type Clock } from "@/modules/shared/domain/port/clock";
import type { Config } from "@/modules/shared/domain/valueobject/config";
import { DbSink } from "@/modules/shared/infra/logging/db-sink";
import { buildSharedModule, type SharedModule } from "@/modules/shared/module";
import {
  buildStudioModule,
  CandidateRepoImpl,
  ResultRepoImpl,
  type CandidateRepo,
  type PublicationUsage,
  type ResultRepo,
  type StudioModule,
} from "@/modules/studio";
import { buildTrendsModule, type TrendsModule } from "@/modules/trends";
import type { Runtime } from "./runtime";

export type Container = ReturnType<typeof buildContainer>;

/**
 * How long rows are kept (housekeeping, hourly on both runtimes). Every table that grows is listed here or trimmed on write:
 * trend_post_snapshots (PostRepoImpl.addSnapshot), trend_posts (TrendFetcher.prune). Kept for good: trend_sources, studio_ideas, studio_idea_assets in use,
 * studio_publications and their insights (social_post_metrics where source = 'insights_job'), settings, hashtag_quota (30 per week at most).
 */
const RETENTION_DAYS: { logs: number; apiCalls: number; sourceStats: number; analytics: number } = {
  logs: DbSink.KEEP_DAYS,
  /** Gemini rate limiter: looks back one (Pacific) day at most. */
  apiCalls: 2,
  /** Follower growth shows 7 days. */
  sourceStats: 8,
  analytics: 90,
};

/** Composition root shared by the Mac and Cloudflare: wires modules together. What differs comes in runtime. */
export function buildContainer(config: Config, runtime: Runtime) {
  if (!config.appSecret)
    throw new Error("APP_SECRET is empty: add it to ~/ai-persona/.env (Mac) or run npm run cf:secrets (Cloudflare)");
  const clock: Clock = { now: () => Date.now() };

  // One options object shared with TrendsService, updated in place when a setting changes.
  const trendOptions: {
    pageSize: { account: number; hashtag: number };
    everyHours: { account: number; hashtag: number };
    accountPriority: number;
  } = { pageSize: { account: 0, hashtag: 0 }, everyHours: { account: 0, hashtag: 0 }, accountPriority: 1 };
  const syncTrends: () => void = () => {
    trendOptions.pageSize.account = config.trends.accountPage;
    trendOptions.pageSize.hashtag = config.trends.hashtagPage;
    trendOptions.everyHours.account = config.trends.accountEveryHours;
    trendOptions.everyHours.hashtag = config.trends.hashtagEveryHours;
    trendOptions.accountPriority = config.trends.accountPriority;
  };
  syncTrends();

  const settings: SettingsModule = buildSettingsModule(
    runtime.database,
    config,
    clock,
    runtime.passwordRounds,
    syncTrends,
  );
  const shared: SharedModule = buildSharedModule(
    config,
    runtime.database,
    runtime.media,
    runtime.logSinks,
    settings.settingsRepo,
    settings.logService,
  );
  const candidateRepo: CandidateRepo = new CandidateRepoImpl(shared.database);
  const resultRepo: ResultRepo = new ResultRepoImpl(shared.database);
  const publicationRepo: PublicationRepo = new PublicationRepoImpl(shared.database);
  const publicationUsage: PublicationUsage = {
    async usedResultIds(): Promise<Set<string>> {
      return new Set((await publicationRepo.list()).flatMap((publication) => publication.resultIds));
    },
    async pendingResultIds(): Promise<Set<string>> {
      return new Set(
        (await publicationRepo.list())
          .filter((publication) => publication.status !== PublicationStatus.PUBLISHED)
          .flatMap((publication) => publication.resultIds),
      );
    },
  };
  const trends: TrendsModule = buildTrendsModule(shared.database, shared.metaClient, shared.clock, trendOptions);
  const studio: StudioModule = buildStudioModule(
    shared.database,
    shared.mediaStore,
    shared.geminiClient,
    config.gemini.textModels,
    settings.personaRepo,
    trends.postRepo,
    trends.trendFetchService,
    publicationUsage,
    shared.clock,
    candidateRepo,
    resultRepo,
  );
  const publishing: PublishingModule = buildPublishingModule(
    shared.database,
    shared.mediaStore,
    shared.metaClient,
    config.meta.pageId,
    studio.aiWriter,
    settings.personaRepo,
    trends.postRepo,
    candidateRepo,
    resultRepo,
    shared.clock,
    publicationRepo,
  );

  const systemStatusService: SystemStatusService = new SystemStatusService(config, shared);
  const analyticsRepo: AnalyticsRepo = new AnalyticsRepo(shared.database);
  const analyticsService: AnalyticsService = new AnalyticsService(
    new AnalyticsClient(shared.metaClient, config.meta.pageId, shared.youtubeClient, () =>
      settings.socialOAuthService.videoAccess(),
    ),
    analyticsRepo,
    shared.clock,
    RETENTION_DAYS.analytics,
  );

  async function scheduledAnalytics(): Promise<AnalyticsPlatform[]> {
    const tiktok: boolean = await settings.socialOAuthService.canReadVideos().catch(() => false);
    return analyticsPlatforms.filter((platform) => {
      if (platform === "tiktok") return tiktok;
      if (platform === "youtube") return shared.youtubeClient.configured;
      return true;
    });
  }

  async function healthCheck(): Promise<void> {
    await shared.database.get("SELECT 1");
  }

  /** Hourly on both runtimes: old trend posts, discarded Flow images (all images past mediaMaxAgeDays on KV), rows past RETENTION_DAYS. */
  async function housekeeping(): Promise<void> {
    const ago: (days: number) => number = (days: number) => shared.clock.now() - days * DAY;
    await trends.trendFetchService.prune();
    await studio.cleanupService.discardedImages(shared.log);
    if (runtime.mediaMaxAgeDays !== null) {
      await studio.cleanupService.staleImages(runtime.mediaMaxAgeDays, shared.log);
    }
    await settings.logService.prune(ago(RETENTION_DAYS.logs));
    await shared.quotaLimiter.prune(ago(RETENTION_DAYS.apiCalls));
    await trends.trendStatsService.pruneSourceStats(ago(RETENTION_DAYS.sourceStats));
    await analyticsRepo.prune(ago(RETENTION_DAYS.analytics));
  }

  return {
    runtime: runtime.name,
    config,
    log: shared.log,
    metaClient: shared.metaClient,
    youtubeClient: shared.youtubeClient,
    authService: settings.authService,
    socialOAuthService: settings.socialOAuthService,
    tuningService: settings.tuningService,
    personaRepo: settings.personaRepo,
    logService: settings.logService,
    systemStatusService,
    sourcesService: trends.sourcesService,
    trendFetchService: trends.trendFetchService,
    trendsService: trends.trendsService,
    trendStatsService: trends.trendStatsService,
    candidatesService: studio.candidatesService,
    postsService: publishing.postsService,
    publishingService: publishing.publishingService,
    insightsService: publishing.insightsService,
    analyticsService,
    scheduledAnalytics,
    watermark: runtime.watermark?.(shared.log) ?? null,
    healthCheck,
    housekeeping,
  };
}
