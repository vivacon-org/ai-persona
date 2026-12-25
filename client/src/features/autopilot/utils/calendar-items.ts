import type { AutopilotView } from "@/features/autopilot/types";
import type { Publication } from "@/features/publishing";
import type { FlowResult } from "@/features/studio";
import { PublicationStatus } from "@/shared/enums";

export type CalendarItem = {
  id: string;
  at: number;
  /** waiting: Autopilot keeps this time for a post that is not approved yet. */
  state: "scheduled" | "published" | "failed" | "waiting";
  results: FlowResult[];
  publication: Publication | null;
};

/** Everything that went out, goes out, or keeps a time, in order. Drafts have no day before they are approved. */
export function calendarItems({ runs, posts }: Pick<AutopilotView, "runs" | "posts">): CalendarItem[] {
  const items: CalendarItem[] = runs
    .filter((run) => run.status === "preparing" || run.status === "review")
    .map(({ id, slotAt, results, publication }) => ({
      id,
      at: slotAt,
      state: "waiting",
      results,
      publication,
    }));
  for (const { publication, results } of posts) {
    const { id, status, scheduledAt, publishedAt } = publication;
    const at: number | null = status === PublicationStatus.PUBLISHED ? publishedAt : scheduledAt;
    if (at === null || status === PublicationStatus.DRAFT) continue;
    const state: CalendarItem["state"] = status === PublicationStatus.PUBLISHING ? "scheduled" : status;
    items.push({ id, at, state, results, publication });
  }
  return items.sort((a, b) => a.at - b.at || a.id.localeCompare(b.id));
}
