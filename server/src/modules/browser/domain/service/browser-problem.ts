import type { BrowserStatus } from "@/modules/browser/domain/valueobject/browser-status";
import { BROWSER_RULES } from "@/modules/browser/domain/valueobject/browser-rules";

/** What stops a new job now, and what the user can do about it; null: nothing. */
export function browserProblem(status: BrowserStatus, service: string): string | null {
  if (!status.linked) return `Connect your browser for ${service} in Settings → Connections.`;
  if (status.paused !== null)
    return `${service} is paused: ${status.paused} Look at its tab, then press Resume in the extension.`;
  if (!status.extension)
    return `No ${service} tab is ready for jobs. Open it in Chrome and turn on the extension in that tab.`;
  if (status.usedToday >= status.dailyLimit)
    return `The limit of ${status.dailyLimit} jobs in 24 hours is reached for ${service}.`;
  if (status.queued >= BROWSER_RULES.maxQueued) return `Too many jobs are waiting for ${service}. Try again later.`;
  return null;
}
