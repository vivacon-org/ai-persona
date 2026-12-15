import {
  SourcesService,
  TrendsService,
  TrendFetcher,
  MetaTrendFeed,
  type HashtagCache,
  type PostRepo,
  type SourceRepo,
  type SourceStatsRepo,
  type TrendFeed,
} from "../modules/trends";
import {
  CandidatesService,
  CleanupService,
  GeminiWriter,
  type AiWriter,
  type CandidateRepo,
  type ResultRepo,
} from "../modules/studio";
import {
  PostsService,
  PostLookup,
  PublishingService,
  InsightsService,
  InstagramPublisher,
  FacebookPublisher,
  MetaInsights,
  type InsightsFeed,
  type MetricsRepo,
  type PublicationRepo,
  type Publisher,
} from "../modules/publishing";
import {
  Auth,
  TuningService,
  PersonaRepoImpl,
  type AuthService,
  type LogRepo,
  type PersonaRepo,
} from "../modules/settings";
import type { CallLog } from "../modules/shared/domain/port/call-log";
import type { Clock } from "../modules/shared/domain/port/clock";
import type { Log } from "../modules/shared/domain/port/logger";
import type { SettingsRepo } from "../modules/shared/domain/port/settings-repo";
import { AppLogger } from "../modules/shared/infra/logging/app-logger";
import { DbSink } from "../modules/shared/infra/logging/db-sink";
import type { Config } from "../modules/shared/domain/valueobject/config";
import { GeminiClient } from "../modules/shared/infra/client/gemini-client";
import type { GeminiApi } from "../modules/shared/infra/client/model/gemini-api";
import type { MetaClient } from "../modules/shared/infra/client/model/meta-client";
import type { ModelList } from "../modules/shared/infra/client/model/model-list";
import type { QuotaLimiter } from "../modules/shared/infra/client/model/quota-limiter";
import { ModelCatalog } from "../modules/shared/infra/client/model-catalog";
import { RateLimiter } from "../modules/shared/infra/client/rate-limiter";
import { MetaGraph } from "../modules/shared/infra/client/meta-graph";
import { SqliteCallLog } from "../modules/shared/infra/persistence/sqlite-call-log";
import { SqliteCandidateRepo, SqliteResultRepo } from "../modules/studio";
import { SqliteHashtagCache, SqlitePostRepo, SqliteSourceRepo, SqliteSourceStatsRepo } from "../modules/trends";
import { SqlitePublicationRepo, SqliteMetricsRepo } from "../modules/publishing";
import { SqliteLogRepo, SqliteSettingsRepo } from "../modules/settings";
import type { Runtime } from "./runtime";

export type Container = ReturnType<typeof buildContainer>;

const DAY: 86400000 = 86_400_000;

/**
 * How long rows are kept (housekeeping, hourly on both runtimes). Every table that grows is listed here or trimmed on write:
 * snapshots (SqlitePostRepo.addSnapshot), trend posts (TrendFetcher.prune). Kept for good: sources, candidates, results in use,
 * publications and their insights (post_metrics), settings, hashtags (30 per week at most).
 */
const RETENTION_DAYS: { logs: number; apiCalls: number; sourceStats: number } = {
  logs: DbSink.KEEP_DAYS,
  /** Gemini rate limiter: looks back one (Pacific) day at most. */
  apiCalls: 2,
  /** Follower growth shows 7 days. */
  sourceStats: 8,
};

/** Composition root shared by the Mac and Cloudflare: the only place that knows the concrete classes. What differs comes in rt. */
export function buildContainer(config: Config, runtime: Runtime) {
  if (!config.appSecret) {
    throw new Error("APP_SECRET is empty: add it to ~/ai-persona/.env (Mac) or run npm run cf:secrets (Cloudflare)");
  }

  const { database, media: mediaStore }: Runtime = runtime;
  const clock: Clock = { now: () => Date.now() };
  const logRepo: LogRepo = new SqliteLogRepo(database);
  const log: Log = new AppLogger([...runtime.logSinks, new DbSink(logRepo)], clock.now);
  const settingsRepo: SettingsRepo = new SqliteSettingsRepo(database);
  const personaRepo: PersonaRepo = new PersonaRepoImpl(settingsRepo);
  const sourceRepo: SourceRepo = new SqliteSourceRepo(database);
  const postRepo: PostRepo = new SqlitePostRepo(database);
  const candidateRepo: CandidateRepo = new SqliteCandidateRepo(database);
  const resultRepo: ResultRepo = new SqliteResultRepo(database);
  const publicationRepo: PublicationRepo = new SqlitePublicationRepo(database);
  const hashtagCache: HashtagCache = new SqliteHashtagCache(database);
  const callLog: CallLog = new SqliteCallLog(database);
  // The Meta usage reading is shared through the database, so every copy of the app pauses at 90%.
  const metaClient: MetaClient = new MetaGraph(
    config.meta.token,
    config.meta.igUserId,
    config.meta.version,
    undefined,
    clock.now,
    {
      load: async () => JSON.parse((await settingsRepo.get("state.metaUsage")) ?? "null"),
      save: (value) => settingsRepo.set("state.metaUsage", JSON.stringify(value)),
    },
  );
  const trendFeed: TrendFeed = new MetaTrendFeed(metaClient, hashtagCache);
  const quotaLimiter: QuotaLimiter = new RateLimiter(callLog, config.gemini.limits);
  const geminiApi: GeminiApi = new GeminiClient(
    config.gemini.apiKey,
    quotaLimiter,
    undefined,
    config.gemini.baseUrl,
    config.gemini.gatewayToken,
  );
  const aiWriter: AiWriter = new GeminiWriter(geminiApi, config.gemini.textModels);
  const publishers: Publisher[] = [
    new InstagramPublisher(metaClient),
    new FacebookPublisher(metaClient, config.meta.pageId),
  ];

  const authService: AuthService = new Auth(settingsRepo, config.appSecret, clock.now, runtime.passwordRounds);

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
  const sourceStatsRepo: SourceStatsRepo = new SqliteSourceStatsRepo(database);
  const metricsRepo: MetricsRepo = new SqliteMetricsRepo(database);
  const insightsFeed: InsightsFeed = new MetaInsights(metaClient);
  const modelList: ModelList = new ModelCatalog(geminiApi, clock.now);
  const trendFetchService: TrendFetcher = new TrendFetcher(
    sourceRepo,
    postRepo,
    trendFeed,
    clock,
    trendOptions,
    sourceStatsRepo,
  );
  const postLookupService: PostLookup = new PostLookup(publicationRepo, resultRepo);
  const tuningService: TuningService = new TuningService(settingsRepo, config, syncTrends, clock.now);
  const cleanupService: CleanupService = new CleanupService(
    resultRepo,
    candidateRepo,
    publicationRepo,
    mediaStore,
    clock,
  );
  const sourcesService: SourcesService = new SourcesService(sourceRepo, postRepo, clock);
  const trendsService: TrendsService = new TrendsService(sourceRepo, postRepo, candidateRepo, clock, trendOptions);
  const candidatesService: CandidatesService = new CandidatesService(
    candidateRepo,
    postRepo,
    resultRepo,
    mediaStore,
    aiWriter,
    personaRepo,
    trendFetchService,
    clock,
    publicationRepo,
  );
  const postsService: PostsService = new PostsService(
    publicationRepo,
    resultRepo,
    candidateRepo,
    postRepo,
    aiWriter,
    personaRepo,
    clock,
    postLookupService,
  );
  const publishingService: PublishingService = new PublishingService(
    publicationRepo,
    resultRepo,
    mediaStore,
    publishers,
    clock,
    postLookupService,
  );
  const insightsService: InsightsService = new InsightsService(
    publicationRepo,
    insightsFeed,
    metricsRepo,
    clock,
  );
  return {
    runtime: runtime.name,
    log,
    logRepo,
    cleanupService,
    config,
    database,
    mediaStore,
    metaClient,
    geminiApi,
    quotaLimiter,
    hashtagCache,
    sourceStatsRepo,
    authService,
    tuningService,
    personaRepo,
    modelList,
    sourcesService,
    trendFetchService,
    trendsService,
    candidatesService,
    postsService,
    publishingService,
    insightsService,
    watermark: runtime.watermark?.(log) ?? null,
    /** Hourly on both runtimes: old trend posts, discarded Flow images (all images past mediaMaxAgeDays on KV), rows past RETENTION_DAYS. */
    housekeeping: async () => {
      const ago: (days: number) => number = (days: number) => clock.now() - days * DAY;
      await trendFetchService.prune();
      await cleanupService.discardedImages(log);
      if (runtime.mediaMaxAgeDays !== null) await cleanupService.staleImages(runtime.mediaMaxAgeDays, log);
      await logRepo.prune(ago(RETENTION_DAYS.logs));
      await callLog.prune(ago(RETENTION_DAYS.apiCalls));
      await sourceStatsRepo.prune(ago(RETENTION_DAYS.sourceStats));
    },
  };
}
