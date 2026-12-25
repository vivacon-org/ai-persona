import { BROWSER_RULES } from "@/modules/browser/domain/valueobject/browser-rules";
import type { FailRule } from "@/modules/browser/domain/valueobject/fail-rule";

/** Jobs that nobody works on or waits for any more. */
export function staleJobs(now: number): FailRule[] {
  return [
    { status: "queued", before: now - BROWSER_RULES.queueMs, error: "No tab took this job in time." },
    {
      status: "running",
      before: now - BROWSER_RULES.leaseMs,
      error: "The tab stopped answering. Look there whether the result is ready.",
    },
    { status: "done", before: now - BROWSER_RULES.keepMs, error: "Nobody asked for this result again." },
  ];
}
