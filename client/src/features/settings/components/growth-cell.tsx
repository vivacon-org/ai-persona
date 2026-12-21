import classes from "@/features/settings/styles/classes";
import { I18N_KEYS, tr } from "@/shared/i18n";
import { compact } from "@/shared/utils";
import type { Growth } from "@/features/settings/types";
import type { JSX } from "react";

/** Followers now and the change over about a week (saved at each fetch, no extra API call). */
export function GrowthCell({ g }: { g?: Growth }): JSX.Element {
  if (!g) return <span className={classes.muted}>{tr(I18N_KEYS.FOLLOWERS_AFTER_NEXT_FETCH)}</span>;
  if (g.before === null || g.beforeAt === null)
    return (
      <span className={classes.muted}>
        {compact(g.followers)} {tr(I18N_KEYS.FOLLOWERS)}
      </span>
    );
  const diff: number = g.followers - g.before;
  const days: number = Math.max(1, Math.round((Date.now() - g.beforeAt) / 86_400_000));
  const pct: number = g.before ? (diff / g.before) * 100 : 0;
  return (
    <span
      title={tr(I18N_KEYS.DAY_S, {
        value1: g.before,
        value2: g.followers,
        value3: days,
      })}
    >
      {compact(g.followers)}{" "}
      <span className={diff > 0 ? classes.okText : diff < 0 ? classes.errorText : classes.muted}>
        {diff >= 0 ? "+" : ""}
        {compact(diff)} ({pct.toFixed(1)}%) / {tr(I18N_KEYS.VALUE1_D, { value1: days })}
      </span>
    </span>
  );
}
