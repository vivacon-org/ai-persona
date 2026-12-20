import type { Post } from "@/modules/trends/domain/entity/post";

/** What the trends tab shows for one post. */
export type RankedPost = Post & {
  perHour: number; // interactions gained per hour (latest window)
  usual: number; // median perHour of the same source
  boost: number; // perHour / usual
};
