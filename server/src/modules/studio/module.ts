import type { PublicationUsage } from "./domain/port/publication-usage";
import type { Clock } from "@/modules/shared/domain/port/clock";
import type { MediaStore } from "@/modules/shared/domain/port/media-store";
import type { PersonaProvider } from "@/modules/shared/domain/port/persona-provider";
import type { GeminiClient } from "@/modules/shared/infra/client/model/gemini-client";
import type { Database } from "@/modules/shared/infra/persistence/model/database";
import type { PostRepo } from "@/modules/trends";
import type { PostRefresher } from "./domain/port/post-refresher";
import type { AiWriter } from "./domain/port/ai-writer";
import type { CandidateRepo } from "./domain/port/candidate-repo";
import type { ResultRepo } from "./domain/port/result-repo";
import { CandidatesService } from "./domain/service/candidates";
import { CleanupService } from "./domain/service/cleanup";
import { GeminiWriter } from "./infra/client/gemini-writer";
import { CandidateRepoImpl } from "./infra/persistence/candidate-repo-impl";
import { ResultRepoImpl } from "./infra/persistence/result-repo-impl";

export type StudioModule = {
  aiWriter: AiWriter;
  candidateRepo: CandidateRepo;
  resultRepo: ResultRepo;
  candidatesService: CandidatesService;
  cleanupService: CleanupService;
};

/** Wires Studio: candidates, prompts, Flow results, AI writer, and media cleanup. */
export function buildStudioModule(
  database: Database,
  mediaStore: MediaStore,
  geminiClient: GeminiClient,
  textModels: string[],
  personaProvider: PersonaProvider,
  postRepo: PostRepo,
  postRefresher: PostRefresher,
  publicationUsage: PublicationUsage,
  clock: Clock,
  candidateRepo: CandidateRepo = new CandidateRepoImpl(database),
  resultRepo: ResultRepo = new ResultRepoImpl(database),
): StudioModule {
  const aiWriter: AiWriter = new GeminiWriter(geminiClient, textModels);
  const candidatesService: CandidatesService = new CandidatesService(
    candidateRepo,
    postRepo,
    resultRepo,
    mediaStore,
    aiWriter,
    personaProvider,
    postRefresher,
    clock,
    publicationUsage,
  );
  const cleanupService: CleanupService = new CleanupService(
    resultRepo,
    candidateRepo,
    publicationUsage,
    mediaStore,
    clock,
  );
  return {
    aiWriter,
    candidateRepo,
    resultRepo,
    candidatesService,
    cleanupService,
  };
}
