import { SourcesService, TrendsService, TrendFetcher, MetaTrendFeed } from "../modules/trends";
import { CandidatesService, CleanupService, GeminiWriter } from "../modules/studio";
import {
  PostsService,
  PostLookup,
  PublishingService,
  InsightsService,
  InstagramPublisher,
  FacebookPublisher,
  MetaInsights,
} from "../modules/publishing";
import { Auth, TuningStore, StoredPersona } from "../modules/settings";
import type { Clock } from "../modules/shared/domain/port/clock";
import { AppLogger } from "../modules/shared/infra/logging/app-logger";
import { DbSink } from "../modules/shared/infra/logging/db-sink";
import type { Config } from "../modules/shared/domain/valueobject/config";
import { GeminiClient } from "../modules/shared/infra/client/gemini-client";
import { ModelCatalog } from "../modules/shared/infra/client/model-catalog";
import { RateLimiter } from "../modules/shared/infra/client/rate-limiter";
import { MetaGraph } from "../modules/shared/infra/client/meta-graph";
import { SqliteCallLog } from "../modules/shared/infra/persistence/sqlite-call-log";
import { SqliteCandidateRepo, SqliteResultRepo } from "../modules/studio";
import { SqliteHashtagCache, SqlitePostRepo, SqliteSourceRepo, SqliteSourceStatsRepo } from "../modules/trends";
import { SqlitePublicationRepo, SqliteMetricsRepo } from "../modules/publishing";
import { SqliteLogRepo, SqliteSettings } from "../modules/settings";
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
  if (!config.appSecret)
    throw new Error("APP_SECRET is empty: add it to ~/ai-persona/.env (Mac) or run npm run cf:secrets (Cloudflare)");
  const { sql: db, media: files }: Runtime = runtime;
  const clock: Clock = { now: () => Date.now() };
  const logRepo: SqliteLogRepo = new SqliteLogRepo(db);
  const log: AppLogger = new AppLogger([...runtime.logSinks, new DbSink(logRepo)], clock.now);
  const settings: SqliteSettings = new SqliteSettings(db);
  const persona: StoredPersona = new StoredPersona(settings);
  const sourceRepo: SqliteSourceRepo = new SqliteSourceRepo(db);
  const postRepo: SqlitePostRepo = new SqlitePostRepo(db);
  const candidateRepo: SqliteCandidateRepo = new SqliteCandidateRepo(db);
  const resultRepo: SqliteResultRepo = new SqliteResultRepo(db);
  const publicationRepo: SqlitePublicationRepo = new SqlitePublicationRepo(db);
  const hashtags: SqliteHashtagCache = new SqliteHashtagCache(db);
  const callLog: SqliteCallLog = new SqliteCallLog(db);
  // The Meta usage reading is shared through the database, so every copy of the app pauses at 90%.
  const meta: MetaGraph = new MetaGraph(
    config.meta.token,
    config.meta.igUserId,
    config.meta.version,
    undefined,
    clock.now,
    {
      load: async () => JSON.parse((await settings.get("state.metaUsage")) ?? "null"),
      save: (value) => settings.set("state.metaUsage", JSON.stringify(value)),
    },
  );
  const feed: MetaTrendFeed = new MetaTrendFeed(meta, hashtags);
  const limiter: RateLimiter = new RateLimiter(callLog, config.gemini.limits);
  const gemini: GeminiClient = new GeminiClient(
    config.gemini.apiKey,
    limiter,
    undefined,
    config.gemini.baseUrl,
    config.gemini.gatewayToken,
  );
  const writer: GeminiWriter = new GeminiWriter(gemini, config.gemini.textModels);
  const publishers: (InstagramPublisher | FacebookPublisher)[] = [
    new InstagramPublisher(meta),
    new FacebookPublisher(meta, config.meta.pageId),
  ];

  const auth: Auth = new Auth(settings, config.appSecret, clock.now, runtime.passwordRounds);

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
  const sourceStatsRepo: SqliteSourceStatsRepo = new SqliteSourceStatsRepo(db);
  const metricsRepo: SqliteMetricsRepo = new SqliteMetricsRepo(db);
  const trendFetchService: TrendFetcher = new TrendFetcher(
    sourceRepo,
    postRepo,
    feed,
    clock,
    trendOptions,
    sourceStatsRepo,
  );
  const postLookupService: PostLookup = new PostLookup(publicationRepo, resultRepo);
  const tuning: TuningStore = new TuningStore(settings, config, syncTrends, clock.now);
  const cleanupService: CleanupService = new CleanupService(resultRepo, candidateRepo, publicationRepo, files, clock);
  const sourcesService: SourcesService = new SourcesService(sourceRepo, postRepo, clock);
  const trendsService: TrendsService = new TrendsService(sourceRepo, postRepo, candidateRepo, clock, trendOptions);
  const candidatesService: CandidatesService = new CandidatesService(
    candidateRepo,
    postRepo,
    resultRepo,
    files,
    writer,
    persona,
    trendFetchService,
    clock,
    publicationRepo,
  );
  const postsService: PostsService = new PostsService(
    publicationRepo,
    resultRepo,
    candidateRepo,
    postRepo,
    writer,
    persona,
    clock,
    postLookupService,
  );
  const publishingService: PublishingService = new PublishingService(
    publicationRepo,
    resultRepo,
    files,
    publishers,
    clock,
    postLookupService,
  );
  const insightsService: InsightsService = new InsightsService(
    publicationRepo,
    new MetaInsights(meta),
    metricsRepo,
    clock,
  );
  return {
    runtime: runtime.name,
    log,
    logRepo,
    cleanupService,
    config,
    db,
    files,
    meta,
    gemini,
    limiter,
    hashtags,
    sourceStatsRepo,
    auth,
    tuning,
    persona,
    models: new ModelCatalog(gemini, clock.now),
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
