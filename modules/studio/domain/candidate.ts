import type { MediaItem } from "../../shared/domain/media";
import type { Brief, PostDraft, PromptKind } from "./brief";

export enum CandidateStatus {
  WAITING = "waiting",
  PROMPTED = "prompted",
  DONE = "done",
  DISCARDED = "discarded",
}

/** The prompt for one image of a picked post, with the post draft from the same AI call. */
export interface Idea {
  brief: Brief;
  kind?: PromptKind; // older ideas have none: image
  prompt: string;
  draft: PostDraft | null;
  at: number;
}

/** A picked post on its way to a Flow image. Images stay on Instagram: we keep only their links. */
export interface Candidate {
  id: string;
  postId: string;
  mediaIndex: number; // the image shown now
  media: MediaItem[]; // Instagram links, refreshed from Meta when they expire
  ideas: (Idea | null)[]; // one prompt per image, same order as media
  status: `${CandidateStatus}`;
  error: string | null;
  createdAt: number;
}

export interface CandidateRepo {
  find(id: string): Promise<Candidate | null>;
  list(): Promise<Candidate[]>;
  save(c: Candidate): Promise<void>;
}
