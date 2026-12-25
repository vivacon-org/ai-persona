/** taken: the app has the file. A job only moves forward; a started one is never started again, it may be paid for. */
export type BrowserJobStatus = "queued" | "running" | "done" | "taken" | "failed" | "cancelled";
