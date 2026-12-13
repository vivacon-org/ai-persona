import type { CandidateStatus } from "@/shared/lib/candidate-status";
import type { MediaItem, MediaType } from "@/shared/lib/media-item";
import type { PublicationFormat } from "@/shared/lib/publication-format";
import type { Platform, PublicationStatus, PublishMode } from "@/shared/lib/publication-status";
import type { ResultStatus } from "@/shared/lib/result-status";

export type { Platform, PublishMode };

export type LogScalar = string | number | boolean | null | undefined;
export type LogData = Record<string, LogScalar | LogScalar[]>;

export type SourceKind = "account" | "hashtag";

export interface Source {
  id: string;
  kind: SourceKind;
  name: string;
  active: boolean;
  addedAt: number;
  lastFetchedAt: number | null;
  lastError: string | null;
  nextCursor: string | null;
}

export type PostStatus = "new" | "picked" | "skipped";

export interface Post {
  id: string;
  sourceId: string;
  username: string | null;
  permalink: string;
  mediaType: MediaType;
  productType: string | null;
  caption: string;
  postedAt: number;
  media: MediaItem[];
  likes: number | null;
  comments: number;
  firstSeenAt: number;
  lastSeenAt: number;
  status: PostStatus;
}

export interface RankedPost extends Post {
  perHour: number;
  usual: number;
  boost: number;
}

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

export interface PlatformResult {
  platform: Platform;
  ok: boolean;
  id?: string;
  permalink?: string;
  error?: string;
}

export interface Publication {
  id: string;
  resultIds: string[];
  caption: string;
  hashtags: string[];
  altText: string;
  locationId: string | null;
  collaborators: string[];
  platforms: Platform[];
  mode: PublishMode;
  format?: PublicationFormat | undefined;
  scheduledAt: number | null;
  status: `${PublicationStatus}`;
  results: PlatformResult[];
  publishedAt: number | null;
  createdAt: number;
  updatedAt: number;
}
