import type { ResultStatus } from "@/modules/studio/domain/valueobject/result-status";

/** One image made in Google Flow for a candidate. */
export type FlowResult = {
  id: string;
  candidateId: string | null;
  mediaIndex: number | null; // which image of the post it was made from
  file: string; // relative to the media folder
  width?: number | null; // pixels, measured in the browser at upload
  height?: number | null;
  bytes?: number | null;
  status: `${ResultStatus}`;
  createdAt: number;
  statusAt?: number | null; // when the status last changed (old images: null)
};
