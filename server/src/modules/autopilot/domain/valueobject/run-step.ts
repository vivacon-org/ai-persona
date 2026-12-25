/** One step is one job: it makes at most one paid picture or clip. */
export enum RunStep {
  /** Reads the watched accounts and hashtags again. Only for a post the user wants now: a timer does it otherwise. */
  TRENDS = "trends",
  IDEA = "idea",
  IMAGE = "image",
  /** Of the newest picture or clip, before it is checked. */
  WATERMARK = "watermark",
  CHECK = "check",
  VIDEO = "video",
  VIDEO_CHECK = "video_check",
  POST = "post",
}
