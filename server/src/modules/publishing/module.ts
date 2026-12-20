import type { Clock } from "@/modules/shared/domain/port/clock";
import type { MediaStore } from "@/modules/shared/domain/port/media-store";
import type { PersonaProvider } from "@/modules/shared/domain/port/persona-provider";
import type { MetaClient } from "@/modules/shared/infra/client/model/meta-client";
import type { Database } from "@/modules/shared/infra/persistence/model/database";
import type { AiWriter, CandidateRepo, ResultRepo } from "@/modules/studio";
import type { PostRepo } from "@/modules/trends";
import type { InsightsFeed } from "./domain/port/insights-feed";
import type { MetricsRepo } from "./domain/port/metrics-repo";
import type { PublicationRepo } from "./domain/port/publication-repo";
import type { Publisher } from "./domain/port/publisher";
import { InsightsService } from "./domain/service/insights";
import { PostLookup } from "./domain/service/post-lookup";
import { PostsService } from "./domain/service/posts";
import { PublishingService } from "./domain/service/publishing";
import { FacebookPublisher } from "./infra/client/facebook-publisher";
import { InstagramPublisher } from "./infra/client/instagram-publisher";
import { MetaInsights } from "./infra/client/meta-insights";
import { MetricsRepoImpl } from "./infra/persistence/metrics-repo-impl";
import { PublicationRepoImpl } from "./infra/persistence/publication-repo-impl";

export type PublishingModule = {
  publicationRepo: PublicationRepo;
  postsService: PostsService;
  publishingService: PublishingService;
  insightsService: InsightsService;
};

/** Wires post drafts, Instagram/Facebook publishing, and insights collection. */
export function buildPublishingModule(
  database: Database,
  mediaStore: MediaStore,
  metaClient: MetaClient,
  pageId: string,
  aiWriter: AiWriter,
  personaProvider: PersonaProvider,
  postRepo: PostRepo,
  candidateRepo: CandidateRepo,
  resultRepo: ResultRepo,
  clock: Clock,
  publicationRepo: PublicationRepo = new PublicationRepoImpl(database),
): PublishingModule {
  const metricsRepo: MetricsRepo = new MetricsRepoImpl(database);
  const publishers: Publisher[] = [new InstagramPublisher(metaClient), new FacebookPublisher(metaClient, pageId)];
  const insightsFeed: InsightsFeed = new MetaInsights(metaClient);
  const postLookupService: PostLookup = new PostLookup(publicationRepo, resultRepo);
  const postsService: PostsService = new PostsService(
    publicationRepo,
    resultRepo,
    candidateRepo,
    postRepo,
    aiWriter,
    personaProvider,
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
  const insightsService: InsightsService = new InsightsService(publicationRepo, insightsFeed, metricsRepo, clock);
  return {
    publicationRepo,
    postsService,
    publishingService,
    insightsService,
  };
}
