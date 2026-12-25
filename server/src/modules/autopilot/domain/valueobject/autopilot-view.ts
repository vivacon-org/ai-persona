import type { AutopilotRun } from "@/modules/autopilot/domain/entity/autopilot-run";
import type { Publication } from "@/modules/publishing";
import type { FlowResult } from "@/modules/studio";
import type { AutopilotSettings } from "./autopilot-settings";
import type { WantedFile } from "./wanted-file";

/** One run with what the page shows of it. */
export type AutopilotRunView = AutopilotRun & {
  /** A step runs right now. */
  working: boolean;
  /** What there is to look at, in the order of the post. While it is made: the finished slides and the best so far. */
  results: FlowResult[];
  publication: Publication | null;
  /** What is still missing while the run is at a picture or clip. */
  wanted: WantedFile[];
};

/** A post with its pictures and videos, in the order of the post. */
export type QueuedPostView = { publication: Publication; results: FlowResult[] };

export type AutopilotView = {
  settings: AutopilotSettings;
  /** Open runs by planned time, then the ones that failed in the last days. */
  runs: AutopilotRunView[];
  /** Every other post, oldest first: drafts that wait for a yes, planned, failed and published ones of the last weeks. */
  posts: QueuedPostView[];
};
