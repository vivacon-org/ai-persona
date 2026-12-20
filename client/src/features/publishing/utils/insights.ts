import type { MetricsRow, Publication } from "@/features/publishing/types";

/** Hours of the day whose posts had the best average reach (needs 3+ measured posts). */
export function bestHoursOf(publications: Publication[], metrics: MetricsRow[]): number[] {
  const latestByPublication: Map<string, MetricsRow> = new Map<string, MetricsRow>();
  for (const metric of metrics)
    if (!metric.error && metric.reach !== null) latestByPublication.set(metric.publicationId, metric);
  if (latestByPublication.size < 3) return [];
  const byHour: Map<number, number[]> = new Map<number, number[]>();
  for (const publication of publications) {
    const metric: MetricsRow | undefined = latestByPublication.get(publication.id);
    if (!metric || !publication.publishedAt) continue;
    const hour: number = new Date(publication.publishedAt).getHours();
    byHour.set(hour, [...(byHour.get(hour) ?? []), metric.reach!]);
  }
  const average: (values: number[]) => number = (values: number[]) =>
    values.reduce((sum, value) => sum + value, 0) / values.length;
  return [...byHour.entries()]
    .sort((first, second) => average(second[1]) - average(first[1]) || first[0] - second[0])
    .slice(0, 3)
    .map(([hour]) => hour);
}
