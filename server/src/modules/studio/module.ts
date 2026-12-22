import type { PublicationUsage } from "./domain/port/publication-usage";
import type { Clock } from "@/modules/shared/domain/port/clock";
import type { MediaStore } from "@/modules/shared/domain/port/media-store";
import type { PersonaProvider } from "@/modules/shared/domain/port/persona-provider";
import type { GeminiClient } from "@/modules/shared/infra/client/model/gemini-client";
import type { Database } from "@/modules/shared/infra/persistence/model/database";
import type { PersonaLibraryService, PersonaRenderService } from "@/modules/persona";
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

/** What the Studio module needs from the rest of the app. Named so same-typed values cannot be swapped silently. */
export type StudioModuleDeps = {
  database: Database;
  /** Every repository reads and writes this tenant's rows only. */
  tenantId: string;
  mediaStore: MediaStore;
  geminiClient: GeminiClient;
  /** Gemini text models, in the order tried. */
  textModels: string[];
  personaProvider: PersonaProvider;
  postRepo: PostRepo;
  postRefresher: PostRefresher;
  publicationUsage: PublicationUsage;
  clock: Clock;
  /** Default to repos on `database`; pass them to share with other modules. */
  candidateRepo?: CandidateRepo;
  resultRepo?: ResultRepo;
  /** Persona tab services: image generation and style presets. */
  personaRenderService?: PersonaRenderService | null;
  personaLibraryService?: PersonaLibraryService | null;
};

/** Wires Studio: candidates, prompts, Flow results, AI writer, and media cleanup. */
export function buildStudioModule(deps: StudioModuleDeps): StudioModule {
  const {
    database,
    mediaStore,
    geminiClient,
    textModels,
    personaProvider,
    postRepo,
    postRefresher,
    publicationUsage,
    clock,
  }: StudioModuleDeps = deps;
  const candidateRepo: CandidateRepo = deps.candidateRepo ?? new CandidateRepoImpl(database, deps.tenantId);
  const resultRepo: ResultRepo = deps.resultRepo ?? new ResultRepoImpl(database, deps.tenantId);
  const aiWriter: AiWriter = new GeminiWriter(geminiClient, textModels);
  const candidatesService: CandidatesService = new CandidatesService({
    candidateRepo,
    postRepo,
    resultRepo,
    mediaStore,
    aiWriter,
    personaProvider,
    postRefresher,
    clock,
    publicationUsage,
    personaRenderService: deps.personaRenderService ?? null,
    personaLibraryService: deps.personaLibraryService ?? null,
  });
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
