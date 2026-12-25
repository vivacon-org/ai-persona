import type { Platform } from "@/modules/publishing";

export type AutopilotSettings = {
  enabled: boolean;
  /** ask: nothing goes out before the user approves it. auto: what passes the quality check is scheduled by itself. */
  approval: "ask" | "auto";
  media: "photos" | "videos" | "both";
  /** Times of the day, "HH:MM", in timeZone. */
  times: string[];
  timeZone: string;
  /** Empty: every connected network that takes the post. */
  platforms: Platform[];
  /** Wishes for every post, in the user's words. */
  note: string;
  presetId: string | null;
  /** Every how many posts one promotes an offer; 0: never. */
  offerEvery: number;
};

/** More posts a day look mass-produced, and networks do not pay for that. */
export const MAX_POSTS_A_DAY: number = 3;
export const MAX_NOTE: number = 500;
export const OFFER_EVERY: readonly number[] = [0, 3, 5, 10];

export const DEFAULT_SETTINGS: AutopilotSettings = {
  enabled: false,
  approval: "ask",
  media: "photos",
  times: ["19:00"],
  timeZone: "UTC",
  platforms: [],
  note: "",
  presetId: null,
  offerEvery: 0,
};
