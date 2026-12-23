import type { Candidate } from "@/modules/studio/domain/entity/candidate";
import type { FlowResult } from "@/modules/studio/domain/entity/flow-result";
import type { Post } from "@/modules/trends";

/** A candidate as the Studio tab lists it: with its trend post (null once pruned) and its live Flow results. */
export type CandidateView = Candidate & {
  post: Post | null;
  results: FlowResult[];
  hasDiscardedResults: boolean;
};
