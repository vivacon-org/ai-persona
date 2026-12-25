/** Jobs to give up on: those in this status, of this tab, that got their status before this time. */
export type FailRule = { status: "queued" | "running" | "done"; worker?: string; before?: number; error: string };
