import type { MediaItem } from "../../../shared/domain/valueobject/media-item";
import type { CandidateStatus } from "../valueobject/candidate-status";
import type { Idea } from "../valueobject/idea";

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
