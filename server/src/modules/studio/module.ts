import type { PublicationRepo } from "../publishing";
import type { Clock } from "../shared/domain/port/clock";
import type { MediaStore } from "../shared/domain/port/media-store";
import type { PersonaProvider } from "../shared/domain/port/persona-provider";
import type { GeminiClient } from "../shared/infra/client/model/gemini-client";
import type { Database } from "../shared/infra/persistence/model/database";
import type { PostRepo } from "../trends";
import type { PostRefresher } from "./domain/port/post-refresher";
import type { AiWriter } from "./domain/port/ai-writer";
import type { CandidateRepo } from "./domain/port/candidate-repo";
import type { ResultRepo } from "./domain/port/result-repo";
import { CandidatesService } from "./domain/service/candidates";
import { CleanupService } from "./domain/service/cleanup";
import { GeminiWriter } from "./infra/client/gemini-writer";
import { SqliteCandidateRepo } from "./infra/persistence/sqlite-candidate-repo";
import { SqliteResultRepo } from "./infra/persistence/sqlite-result-repo";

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
  publicationRepo: PublicationRepo,
  clock: Clock,
  candidateRepo: CandidateRepo = new SqliteCandidateRepo(database),
  resultRepo: ResultRepo = new SqliteResultRepo(database),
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
    publicationRepo,
  );
  const cleanupService: CleanupService = new CleanupService(
    resultRepo,
    candidateRepo,
    publicationRepo,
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
