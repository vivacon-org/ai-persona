import type { Clock } from "@/modules/shared/domain/port/clock";
import type { MediaStore } from "@/modules/shared/domain/port/media-store";
import type { PersonaProvider } from "@/modules/shared/domain/port/persona-provider";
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
import { MetricsRepoImpl } from "./infra/persistence/metrics-repo-impl";
import { PublicationRepoImpl } from "./infra/persistence/publication-repo-impl";

export type PublishingModule = {
  publicationRepo: PublicationRepo;
  postsService: PostsService;
  publishingService: PublishingService;
  insightsService: InsightsService;
};

/** What the publishing module needs from the rest of the app. Named so same-typed values cannot be swapped silently. */
export type PublishingModuleDeps = {
  database: Database;
  /** Every repository reads and writes this tenant's rows only. */
  tenantId: string;
  mediaStore: MediaStore;
  /** The networks posts can go to, and the ones whose numbers can be read: from the enabled plugins. */
  publishers: readonly Publisher[];
  insightsFeeds: readonly InsightsFeed[];
  aiWriter: AiWriter;
  personaProvider: PersonaProvider;
  postRepo: PostRepo;
  candidateRepo: CandidateRepo;
  resultRepo: ResultRepo;
  clock: Clock;
  /** Defaults to a repo on `database`; pass one to share it with other modules. */
  publicationRepo?: PublicationRepo;
};

/** Wires post drafts, publishing and insights collection. */
export function buildPublishingModule(deps: PublishingModuleDeps): PublishingModule {
  const {
    database,
    mediaStore,
    publishers,
    insightsFeeds,
    aiWriter,
    personaProvider,
    postRepo,
    candidateRepo,
    resultRepo,
    clock,
  }: PublishingModuleDeps = deps;
  const publicationRepo: PublicationRepo = deps.publicationRepo ?? new PublicationRepoImpl(database, deps.tenantId);
  const metricsRepo: MetricsRepo = new MetricsRepoImpl(database, deps.tenantId);
  const postLookupService: PostLookup = new PostLookup(publicationRepo, resultRepo, publishers);
  const postsService: PostsService = new PostsService({
    publicationRepo,
    resultRepo,
    candidateRepo,
    postRepo,
    aiWriter,
    personaProvider,
    clock,
    postLookupService,
    publishers,
  });
  const publishingService: PublishingService = new PublishingService({
    publicationRepo,
    resultRepo,
    mediaStore,
    publishers,
    clock,
    postLookupService,
  });
  const insightsService: InsightsService = new InsightsService(publicationRepo, insightsFeeds, metricsRepo, clock);
  return {
    publicationRepo,
    postsService,
    publishingService,
    insightsService,
  };
}
