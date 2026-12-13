import type { Post } from "../entity/post";

/** What the trends tab shows for one post. */
export interface RankedPost extends Post {
  perHour: number; // interactions gained per hour (latest window)
  usual: number; // median perHour of the same source
  boost: number; // perHour / usual
}
