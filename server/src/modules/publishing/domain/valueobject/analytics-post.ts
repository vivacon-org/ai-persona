import type { JsonValue } from "@/modules/shared/domain/valueobject/json-value";

export type AnalyticsMetric = "likes" | "comments" | "shares" | "reactions" | "views" | "reach" | "saved";
export type AnalyticsCounts = Partial<Record<AnalyticsMetric, number>>;
export type DisplayCounts = Record<AnalyticsMetric, number | null>;
export type DailyActivity = { date: string; counts: DisplayCounts };
export function completeCounts(counts: AnalyticsCounts): DisplayCounts {
  return {
    views: null,
    likes: null,
    comments: null,
    shares: null,
    reactions: null,
    reach: null,
    saved: null,
    ...counts,
  };
}
export type AnalyticsReading = { at: number; counts: AnalyticsCounts };
export type AnalyticsPost = {
  id: string;
  title: string;
  publishedAt: number | null;
  url: string | null;
  thumbnail: string | null;
  counts: AnalyticsCounts;
};
export type AnalyticsPage = { posts: AnalyticsPost[]; next: string | null };
export type AnalyticsView = {
  posts: (Omit<AnalyticsPost, "counts"> & {
    counts: DisplayCounts;
    history: { at: number; counts: DisplayCounts }[];
    daily: DailyActivity[];
  })[];
  next: string | null;
  historyError?: string;
};

/** Keeps the whole, non-negative numbers of a provider's answer (a number or a string of digits). */
export function parseCounts(values: Partial<Record<AnalyticsMetric, JsonValue | undefined>>): AnalyticsCounts {
  const result: AnalyticsCounts = {};
  for (const [key, value] of Object.entries(values)) {
    const count: number =
      typeof value === "number" || (typeof value === "string" && /^\d+$/.test(value)) ? Number(value) : Number.NaN;
    if (Number.isSafeInteger(count) && count >= 0) result[key as AnalyticsMetric] = count;
  }
  return result;
}
