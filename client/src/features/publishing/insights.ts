import { type MetricsRow, type Publication } from "@/shared/api/api";

/** Hours of the day whose posts had the best average reach (needs 3+ measured posts). */
export function bestHoursOf(pubs: Publication[], metrics: MetricsRow[]): number[] {
  const last = new Map<string, MetricsRow>();
  for (const m of metrics) if (!m.error && m.reach !== null) last.set(m.publicationId, m);
  if (last.size < 3) return [];
  const byHour = new Map<number, number[]>();
  for (const p of pubs) {
    const m = last.get(p.id);
    if (!m || !p.publishedAt) continue;
    const h = new Date(p.publishedAt).getHours();
    byHour.set(h, [...(byHour.get(h) ?? []), m.reach!]);
  }
  const avg = (a: number[]) => a.reduce((s, x) => s + x, 0) / a.length;
  return [...byHour.entries()].sort((a, b) => avg(b[1]) - avg(a[1]) || a[0] - b[0]).slice(0, 3).map(([h]) => h);
}
