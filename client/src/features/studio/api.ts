import type { CandidateStatus } from "@/shared/lib/candidate-status";
import type { MediaItem } from "@/shared/lib/media-item";
import type { ResultStatus } from "@/shared/lib/result-status";
import type { Post } from "@/features/trends";

export interface Brief {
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
}

export type PromptKind = "image" | "video";

export interface PostDraft {
  caption: string;
  hashtags: string[];
  altText: string;
}

export interface Idea {
  brief: Brief;
  kind?: PromptKind;
  prompt: string;
  draft: PostDraft | null;
  at: number;
}

export interface Candidate {
  id: string;
  postId: string;
  mediaIndex: number;
  media: MediaItem[];
  ideas: (Idea | null)[];
  status: `${CandidateStatus}`;
  error: string | null;
  createdAt: number;
}

export interface FlowResult {
  id: string;
  candidateId: string;
  mediaIndex: number | null;
  file: string;
  width?: number | null;
  height?: number | null;
  bytes?: number | null;
  status: `${ResultStatus}`;
  createdAt: number;
  statusAt?: number | null;
}

export type CandidateView = Candidate & { post: Post | null; results: FlowResult[] };
