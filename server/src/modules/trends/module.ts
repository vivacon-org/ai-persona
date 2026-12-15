import type { Clock } from "../shared/domain/port/clock";
import type { MetaClient } from "../shared/infra/client/model/meta-client";
import type { Database } from "../shared/infra/persistence/model/database";
import type { CandidateRepo } from "../studio";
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
import { SqliteHashtagCache } from "./infra/persistence/sqlite-hashtag-cache";
import { SqlitePostRepo } from "./infra/persistence/sqlite-post-repo";
import { SqliteSourceRepo } from "./infra/persistence/sqlite-source-repo";
import { SqliteSourceStatsRepo } from "./infra/persistence/sqlite-source-stats-repo";

export type TrendsModule = {
  postRepo: PostRepo;
  sourcesService: SourcesService;
  trendsService: TrendsService;
  trendFetchService: TrendFetcher;
  trendStatsService: TrendStatsService;
};

/** Wires watched sources, trend fetching, ranking, hashtag budget, and follower growth. */
export function buildTrendsModule(
  database: Database,
  metaClient: MetaClient,
  clock: Clock,
  trendOptions: TrendOptions,
  candidateRepo: CandidateRepo,
): TrendsModule {
  const sourceRepo: SourceRepo = new SqliteSourceRepo(database);
  const postRepo: PostRepo = new SqlitePostRepo(database);
  const hashtagCache: HashtagCache = new SqliteHashtagCache(database);
  const sourceStatsRepo: SourceStatsRepo = new SqliteSourceStatsRepo(database);
  const trendFeed: TrendFeed = new MetaTrendFeed(metaClient, hashtagCache);
  const trendFetchService: TrendFetcher = new TrendFetcher(
    sourceRepo,
    postRepo,
    trendFeed,
    clock,
    trendOptions,
    sourceStatsRepo,
  );
  const sourcesService: SourcesService = new SourcesService(sourceRepo, postRepo, clock);
  const trendsService: TrendsService = new TrendsService(sourceRepo, postRepo, candidateRepo, clock, trendOptions);
  const trendStatsService: TrendStatsService = new TrendStatsService(hashtagCache, sourceStatsRepo);
  return {
    postRepo,
    sourcesService,
    trendsService,
    trendFetchService,
    trendStatsService,
  };
}
