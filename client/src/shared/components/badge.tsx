import type { ComponentPropsWithoutRef } from "react";

export type BadgeTone =
  "neutral" | "hot" | "fire" | "acct" | "light" | "draft" | "scheduled" | "publishing" | "published" | "failed";

type BadgeProps = ComponentPropsWithoutRef<"span"> & { tone?: BadgeTone; status?: boolean };

export function Badge({ tone = "neutral", status, className, ...props }: BadgeProps) {
  const classes: string = ["badge", status ? "status-label" : "", tone === "neutral" ? "" : tone, className]
    .filter(Boolean)
    .join(" ");
  return <span {...props} className={classes} />;
}
