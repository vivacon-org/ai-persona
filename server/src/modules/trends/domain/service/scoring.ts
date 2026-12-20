import { engagementOf, type Post } from "@/modules/trends/domain/entity/post";
import type { RankedPost } from "@/modules/trends/domain/valueobject/ranked-post";
import type { Snapshot } from "@/modules/trends/domain/valueobject/snapshot";

const HOUR: 3600000 = 3_600_000;
/** Growth is measured between snapshots at least this far apart. Storage keeps only what that needs (PostRepoImpl.addSnapshot). */
export const RATE_GAP_MS: number = 30 * 60_000;

/**
 * Interactions gained per hour. With two or more snapshots: growth between the last two
 * (at least 30 minutes apart). Otherwise: total interactions divided by the post's age.
 */
export function perHour(post: Post, snapshots: Snapshot[], now: number): number {
  const sorted: Snapshot[] = [...snapshots].sort((a, b) => a.at - b.at);
  const last: Snapshot | undefined = sorted.at(-1);
  if (last) {
    for (let i: number = sorted.length - 2; i >= 0; i--) {
      const prev: Snapshot | undefined = sorted[i];
      if (!prev) continue;
      const hours: number = (last.at - prev.at) / HOUR;
      if (last.at - prev.at >= RATE_GAP_MS) {
        const gain: number = engagementOf(last.likes, last.comments) - engagementOf(prev.likes, prev.comments);
        return Math.max(0, gain) / hours;
      }
    }
  }
  const ageHours: number = Math.max(1, (now - post.postedAt) / HOUR);
  return engagementOf(post.likes, post.comments) / ageHours;
}

export function median(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted: number[] = [...values].sort((a, b) => a - b);
  const mid: number = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? (sorted[mid] ?? 0) : ((sorted[mid - 1] ?? 0) + (sorted[mid] ?? 0)) / 2;
}

/**
 * Ranks posts by how fast they grow compared with their own source.
 * A small account that suddenly takes off beats a big account's normal post.
 * Ties: higher perHour, then newer, then id.
 */
export function rank(posts: Post[], snapshotsByPost: Map<string, Snapshot[]>, now: number): RankedPost[] {
  const withRate: { post: Post; rate: number }[] = posts.map((post) => ({
    post,
    rate: perHour(post, snapshotsByPost.get(post.id) ?? [], now),
  }));
  const bySource: Map<string, number[]> = new Map<string, number[]>();
  for (const { post, rate } of withRate) {
    bySource.set(post.sourceId, [...(bySource.get(post.sourceId) ?? []), rate]);
  }
  const usualBySource: Map<string, number> = new Map([...bySource].map(([id, rates]) => [id, median(rates)]));
  return withRate
    .map(({ post, rate }) => {
      const usual: number = usualBySource.get(post.sourceId) ?? 0;
      return { ...post, perHour: rate, usual, boost: usual > 0 ? rate / usual : rate > 0 ? 1 : 0 };
    })
    .sort((a, b) => b.boost - a.boost || b.perHour - a.perHour || b.postedAt - a.postedAt || a.id.localeCompare(b.id));
}
