import type { PublicationUsage } from "./domain/port/publication-usage";
import type { Log } from "@/modules/shared/domain/port/logger";
import type { Clock } from "@/modules/shared/domain/port/clock";
import type { MediaStore } from "@/modules/shared/domain/port/media-store";
import type { CharacterProvider } from "@/modules/shared/domain/port/character-provider";
import type { TextAi } from "@/modules/shared/domain/port/text-ai";
import type { Database } from "@/modules/shared/infra/persistence/model/database";
import type { CharacterLibraryService, CharacterRenderService } from "@/modules/character";
import type { PostRepo } from "@/modules/trends";
import type { VideoDownloader } from "./domain/port/video-downloader";
import type { PostRefresher } from "./domain/port/post-refresher";
import type { AiWriter } from "./domain/port/ai-writer";
import type { CandidateRepo } from "./domain/port/candidate-repo";
import type { ResultRepo } from "./domain/port/result-repo";
import { CandidatesService } from "./domain/service/candidates";
import { CleanupService } from "./domain/service/cleanup";
import { TextAiWriter } from "./infra/client/text-ai-writer";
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
  /** Every repository reads and writes this persona's rows only. */
  personaId: string;
  mediaStore: MediaStore;
  textAi: TextAi;
  characterProvider: CharacterProvider;
  postRepo: PostRepo;
  postRefresher: PostRefresher;
  publicationUsage: PublicationUsage;
  clock: Clock;
  /** Default to repos on `database`; pass them to share with other modules. */
  candidateRepo?: CandidateRepo;
  resultRepo?: ResultRepo;
  /** Persona tab services: image generation and style presets. */
  characterRenderService?: CharacterRenderService | null;
  characterLibraryService?: CharacterLibraryService | null;
  videoDownloader?: VideoDownloader | null;
  log?: Log;
};

/** Wires Studio: candidates, prompts, Flow results, AI writer, and media cleanup. */
export function buildStudioModule(deps: StudioModuleDeps): StudioModule {
  const {
    database,
    mediaStore,
    textAi,
    characterProvider,
    postRepo,
    postRefresher,
    publicationUsage,
    clock,
  }: StudioModuleDeps = deps;
  const candidateRepo: CandidateRepo = deps.candidateRepo ?? new CandidateRepoImpl(database, deps.personaId);
  const resultRepo: ResultRepo = deps.resultRepo ?? new ResultRepoImpl(database, deps.personaId);
  const aiWriter: AiWriter = new TextAiWriter(textAi);
  const candidatesService: CandidatesService = new CandidatesService({
    candidateRepo,
    postRepo,
    resultRepo,
    mediaStore,
    aiWriter,
    characterProvider,
    postRefresher,
    clock,
    publicationUsage,
    characterRenderService: deps.characterRenderService ?? null,
    characterLibraryService: deps.characterLibraryService ?? null,
    videoDownloader: deps.videoDownloader ?? null,
    ...(deps.log ? { log: deps.log } : {}),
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
