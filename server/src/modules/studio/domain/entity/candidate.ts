import type { MediaItem } from "@/modules/shared/domain/valueobject/media-item";
import type { CandidateStatus } from "@/modules/studio/domain/valueobject/candidate-status";
import type { Idea } from "@/modules/studio/domain/valueobject/idea";

/** A picked post on its way to a Flow image. Images stay on Instagram: we keep only their links. */
export type Candidate = {
  id: string;
  postId: string;
  mediaIndex: number; // the image shown now
  media: MediaItem[]; // Instagram links, refreshed from Meta when they expire
  ideas: (Idea | null)[]; // one prompt per image, same order as media
  status: `${CandidateStatus}`;
  error: string | null;
  createdAt: number;
};
