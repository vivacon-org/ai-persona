/** What callers, the bridge and the extension say to each other. */
export type JobKind = "image" | "video";
export type JobStatus = "queued" | "running" | "done" | "failed" | "cancelled";

/** A picture that goes with the prompt; data is base64. */
export type JobFile = { name: string; mimeType: string; data: string };

export type JobRequest = {
  kind: JobKind;
  prompt: string;
  files: JobFile[];
  /** A picture for a whole phone screen (9:16), such as the first frame of a video. */
  tall: boolean;
};

/** A job as the extension gets it. */
export type WorkerJob = JobRequest & { id: string };

export type JobOutput = { mimeType: string; bytes: number; width: number | null; height: number | null };

export type JobView = { id: string; kind: JobKind; status: JobStatus; error: string | null; output: JobOutput | null };

export type BridgeStatus = {
  /** Whether a Flow tab with the extension turned on is asking for jobs. */
  extension: boolean;
  /** Why no job is started, until the user resumes; null while it works. */
  paused: string | null;
  queued: number;
  running: number;
  usedToday: number;
  dailyLimit: number;
};
