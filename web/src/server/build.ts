import {
  CandidatesService, CleanupService, InsightsService, PostLookup, PostsService, PublishingService, SourcesService, TrendFetcher, TrendsService,
} from "../domain/services";
import type { Clock } from "../domain/ports";
import { AppLogger, DbSink } from "../infra/log";
import { StoredPersona } from "../infra/persona";
import type { Config } from "../infra/config";
import { GeminiClient, GeminiWriter, ModelCatalog, RateLimiter } from "../infra/gemini";
import { FacebookPublisher, InstagramPublisher, MetaGraph, MetaInsights, MetaTrendFeed } from "../infra/meta";
import {
  SqliteCallLog, SqliteCandidateRepo, SqliteHashtagCache, SqlitePostRepo, SqlitePublicationRepo, SqliteResultRepo,
  SqliteLogRepo, SqliteMetricsRepo, SqliteSettings, SqliteSourceRepo, SqliteSourceStatsRepo,
} from "../infra/sqlite";
import { Auth } from "./auth";
import type { Runtime } from "./runtime";
import { TuningStore } from "./tuning";

export type Container = ReturnType<typeof buildContainer>;

const DAY = 86_400_000;

/**
 * How long rows are kept (housekeeping, hourly on both runtimes). Every table that grows is listed here or trimmed on write:
 * snapshots (SqlitePostRepo.addSnapshot), trend posts (TrendFetcher.prune). Kept for good: sources, candidates, results in use,
 * publications and their insights (post_metrics), settings, hashtags (30 per week at most).
 */
export const RETENTION_DAYS = {
  logs: DbSink.KEEP_DAYS,
  /** Gemini rate limiter: looks back one (Pacific) day at most. */
  apiCalls: 2,
  /** Follower growth shows 7 days. */
  sourceStats: 8,
};

/** Composition root shared by the Mac and Cloudflare: the only place that knows the concrete classes. What differs comes in rt. */
export function buildContainer(config: Config, rt: Runtime) {
  if (!config.appSecret) throw new Error("APP_SECRET is empty: add it to ~/ai-persona/.env (Mac) or run npm run cf:secrets (Cloudflare)");
  const { sql: db, media: files } = rt;
  const clock: Clock = { now: () => Date.now() };
  const logs = new SqliteLogRepo(db);
  const log = new AppLogger([...rt.logSinks, new DbSink(logs)], clock.now);
  const settings = new SqliteSettings(db);
  const persona = new StoredPersona(settings);
  const sources = new SqliteSourceRepo(db);
  const posts = new SqlitePostRepo(db);
  const candidates = new SqliteCandidateRepo(db);
  const results = new SqliteResultRepo(db);
  const publications = new SqlitePublicationRepo(db);
  const hashtags = new SqliteHashtagCache(db);
  const callLog = new SqliteCallLog(db);
  // The Meta usage reading is shared through the database, so every copy of the app pauses at 90%.
  const meta = new MetaGraph(config.meta.token, config.meta.igUserId, config.meta.version, undefined, clock.now, {
    load: async () => JSON.parse((await settings.get("state.metaUsage")) ?? "null"),
    save: (v) => settings.set("state.metaUsage", JSON.stringify(v)),
  });
  const feed = new MetaTrendFeed(meta, hashtags);
  const limiter = new RateLimiter(callLog, config.gemini.limits);
  const gemini = new GeminiClient(config.gemini.apiKey, limiter, undefined, config.gemini.baseUrl, config.gemini.gatewayToken);
  const ai = new GeminiWriter(gemini, config.gemini.textModels);
  const publishers = [new InstagramPublisher(meta), new FacebookPublisher(meta, config.meta.pageId)];

  const auth = new Auth(settings, config.appSecret, clock.now, rt.passwordRounds);

  // One options object shared with TrendsService, updated in place when a setting changes.
  const trendOpts = { pageSize: { account: 0, hashtag: 0 }, everyHours: { account: 0, hashtag: 0 }, accountPriority: 1 };
  const syncTrends = () => {
    trendOpts.pageSize.account = config.trends.accountPage;
    trendOpts.pageSize.hashtag = config.trends.hashtagPage;
    trendOpts.everyHours.account = config.trends.accountEveryHours;
    trendOpts.everyHours.hashtag = config.trends.hashtagEveryHours;
    trendOpts.accountPriority = config.trends.accountPriority;
  };
  syncTrends();
  const sourceStats = new SqliteSourceStatsRepo(db);
  const trendFetch = new TrendFetcher(sources, posts, feed, clock, trendOpts, sourceStats);
  const lookup = new PostLookup(publications, results);
  const tuning = new TuningStore(settings, config, syncTrends, clock.now);
  const cleanup = new CleanupService(results, candidates, publications, files, clock);
  const container = {
    runtime: rt.name, log, logs, cleanup,
    config, db, files, meta, gemini, limiter, hashtags, sourceStats, auth, tuning, persona, models: new ModelCatalog(gemini, clock.now),
    sources: new SourcesService(sources, posts, clock),
    trendFetch,
    trends: new TrendsService(sources, posts, candidates, clock, trendOpts),
    candidates: new CandidatesService(candidates, posts, results, files, ai, persona, trendFetch, clock, publications),
    posts: new PostsService(publications, results, candidates, posts, ai, persona, clock, lookup),
    publishing: new PublishingService(publications, results, files, publishers, clock, lookup),
    insights: new InsightsService(publications, new MetaInsights(meta), new SqliteMetricsRepo(db), clock),
    watermark: config.features.watermarkRemoval ? (rt.watermark ?? null) : null,
    /** Hourly on both runtimes: old trend posts, discarded Flow images (all images past mediaMaxAgeDays on KV), rows past RETENTION_DAYS. */
    housekeeping: async () => {
      const ago = (days: number) => clock.now() - days * DAY;
      await trendFetch.prune();
      await cleanup.discardedImages(log);
      if (rt.mediaMaxAgeDays !== null) await cleanup.staleImages(rt.mediaMaxAgeDays, log);
      await logs.prune(ago(RETENTION_DAYS.logs));
      await callLog.prune(ago(RETENTION_DAYS.apiCalls));
      await sourceStats.prune(ago(RETENTION_DAYS.sourceStats));
    },
  };
  return container;
}

