import type { Publication } from "@/features/publishing";
import type { FlowResult } from "@/features/studio";

export type AutopilotMedia = "photos" | "videos" | "both";

export type AutopilotSettings = {
  enabled: boolean;
  /** ask: nothing goes out before the user says yes. auto: what passes the quality check is scheduled. */
  approval: "ask" | "auto";
  media: AutopilotMedia;
  /** "HH:MM" on the wall in timeZone. */
  times: string[];
  timeZone: string;
  /** Empty: every connected network that takes the format. */
  platforms: string[];
  note: string;
  presetId: string | null;
  /** Every n-th post promotes an offer; 0: none. */
  offerEvery: number;
};

/** One picture or clip of a post. */
export type RunSlide = {
  media: "photo" | "video";
  /** Null while it is still to be made. */
  resultId: string | null;
  problems: string[];
};

/** A picture or clip that is missing: the user can make it elsewhere from the prompt and add it. */
export type WantedFile = {
  /** The place in the post, from 0. */
  place: number;
  /** Which picture of the trend it is for: the upload says so. */
  index: number;
  media: "photo" | "video";
  prompt: string;
};

export type AutopilotRun = {
  id: string;
  /** The idea in Studio. */
  candidateId: string | null;
  slotAt: number;
  media: "photo" | "video";
  status: "preparing" | "review" | "approved" | "failed";
  step: "trends" | "idea" | "image" | "watermark" | "check" | "video" | "video_check" | "post";
  /** In the order of the post, several for a carousel; empty until there is an idea. */
  slides: RunSlide[];
  /** The place in slides that is worked on. */
  slide: number;
  /** The clip that is worked on. */
  videoId: string | null;
  /** Started with "Make a post now". */
  manual: boolean;
  /** What the watermark step did; null when it did not run. */
  watermark: "none" | "removed" | "failed" | null;
  /** 0 to 100, from the quality check. */
  score: number | null;
  problems: string[];
  error: string | null;
  /** A step runs right now. */
  working: boolean;
  /** What there is to look at so far, in the order of the post. */
  results: FlowResult[];
  publication: Publication | null;
  /** What is missing while the run is at a picture or clip. */
  wanted: WantedFile[];
  createdAt: number;
};

/** A post that Autopilot is not working on, with its pictures and videos. */
export type QueuedPost = { publication: Publication; results: FlowResult[] };

export type AutopilotView = {
  settings: AutopilotSettings;
  runs: AutopilotRun[];
  /** Drafts that wait for a yes, planned, failed and published posts of the last weeks; oldest first. */
  posts: QueuedPost[];
};
