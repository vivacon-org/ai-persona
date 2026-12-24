import type { CandidateStatus, ResultStatus } from "@/shared/enums";
import type { MediaItem } from "@/shared/types";
import type { Post } from "@/features/trends";

export type TextMode = "none" | "reference" | "catchy";

export type BriefPart = { seconds: number; onScreenText?: string };

export type Brief = {
  pose: string;
  outfit: string;
  setting: string;
  lighting: string;
  camera: string;
  mood: string;
  shot?: string;
  moment?: string;
  action?: string;
  cameraMove?: string;
  sound?: string;
  music?: string;
  /** The clips to make in Flow, in order (older ideas have none). */
  parts?: BriefPart[];
  textMode?: TextMode;
  /** The public link the AI watched. */
  videoUrl?: string;
  /** cover: the AI could not see the video of the Reel. */
  writtenFrom?: "video" | "cover";
};

export type PromptKind = "image" | "video";

export type PostDraft = {
  caption: string;
  hashtags: string[];
  altText: string;
};

export type Idea = {
  brief: Brief;
  kind?: PromptKind;
  prompt: string;
  draft: PostDraft | null;
  at: number;
  /** The style preset (Persona tab) the prompt was written with. */
  presetId?: string;
};

export type Candidate = {
  id: string;
  postId: string;
  mediaIndex: number;
  media: MediaItem[];
  ideas: (Idea | null)[];
  status: `${CandidateStatus}`;
  error: string | null;
  createdAt: number;
};

export type FlowResult = {
  id: string;
  candidateId: string | null;
  mediaIndex: number | null;
  file: string;
  width?: number | null;
  height?: number | null;
  bytes?: number | null;
  status: `${ResultStatus}`;
  createdAt: number;
  statusAt?: number | null;
};

export type CandidateView = Candidate & { post: Post | null; results: FlowResult[]; hasDiscardedResults?: boolean };
