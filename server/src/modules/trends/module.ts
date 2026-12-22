import type { Clock } from "@/modules/shared/domain/port/clock";
import type { MetaClient } from "@/modules/shared/infra/client/model/meta-client";
import type { Database } from "@/modules/shared/infra/persistence/model/database";
import type { HashtagCache } from "./domain/port/hashtag-cache";
import type { PostRepo } from "./domain/port/post-repo";
import type { SourceRepo } from "./domain/port/source-repo";
import type { SourceStatsRepo } from "./domain/port/source-stats-repo";
import type { TrendFeed } from "./domain/port/trend-feed";
import { SourcesService } from "./domain/service/sources";
import { TrendFetcher } from "./domain/service/trend-fetcher";
import { TrendStatsService } from "./domain/service/trend-stats";
import { TrendsService } from "./domain/service/trends";
import type { TrendOptions } from "./domain/valueobject/trend-options";
import { MetaTrendFeed } from "./infra/client/meta-trends";
import { HashtagCacheImpl } from "./infra/persistence/hashtag-cache-impl";
import { PostRepoImpl } from "./infra/persistence/post-repo-impl";
import { SourceRepoImpl } from "./infra/persistence/source-repo-impl";
import { SourceStatsRepoImpl } from "./infra/persistence/source-stats-repo-impl";

export type TrendsModule = {
  postRepo: PostRepo;
  sourcesService: SourcesService;
  trendsService: TrendsService;
  trendFetchService: TrendFetcher;
  trendStatsService: TrendStatsService;
};

/** What the trends module needs from the rest of the app. */
export type TrendsModuleDeps = {
  database: Database;
  /** Every repository reads and writes this tenant's rows only. */
  tenantId: string;
  metaClient: MetaClient;
  clock: Clock;
  /** Shared with the services and updated in place when a setting changes. */
  trendOptions: TrendOptions;
};

/** Wires watched sources, trend fetching, ranking, hashtag budget, and follower growth. */
export function buildTrendsModule({
  database,
  tenantId,
  metaClient,
  clock,
  trendOptions,
}: TrendsModuleDeps): TrendsModule {
  const sourceRepo: SourceRepo = new SourceRepoImpl(database, tenantId);
  const postRepo: PostRepo = new PostRepoImpl(database, tenantId);
  const hashtagCache: HashtagCache = new HashtagCacheImpl(database, tenantId);
  const sourceStatsRepo: SourceStatsRepo = new SourceStatsRepoImpl(database, tenantId);
  const trendFeed: TrendFeed = new MetaTrendFeed(metaClient, hashtagCache);
  const trendFetchService: TrendFetcher = new TrendFetcher({
    sourceRepo,
    postRepo,
    trendFeed,
    clock,
    opts: trendOptions,
    sourceStatsRepo,
  });
  const sourcesService: SourcesService = new SourcesService(sourceRepo, postRepo, clock);
  const trendsService: TrendsService = new TrendsService(sourceRepo, postRepo, clock, trendOptions);
  const trendStatsService: TrendStatsService = new TrendStatsService(hashtagCache, sourceStatsRepo);
  return {
    postRepo,
    sourcesService,
    trendsService,
    trendFetchService,
    trendStatsService,
  };
}
