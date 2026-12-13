import { compact } from "@/shared/api/api";
import type { Growth } from "./api";

/** Followers now and the change over about a week (saved at each fetch, no extra API call). */
export function GrowthCell({ g }: { g?: Growth }) {
  if (!g) return <span className="muted">followers after next fetch</span>;
  if (g.before === null || g.beforeAt === null) return <span className="muted">{compact(g.followers)} followers</span>;
  const diff = g.followers - g.before;
  const days = Math.max(1, Math.round((Date.now() - g.beforeAt) / 86_400_000));
  const pct = g.before ? (diff / g.before) * 100 : 0;
  return (
    <span title={`${g.before} → ${g.followers} in ${days} day(s)`}>
      {compact(g.followers)} <span className={diff > 0 ? "ok-text" : diff < 0 ? "error-text" : "muted"}>{diff >= 0 ? "+" : ""}{compact(diff)} ({pct.toFixed(1)}%) / {days}d</span>
    </span>
  );
}
