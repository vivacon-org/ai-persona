import type { ComponentPropsWithoutRef, JSX } from "react";
import classes from "@/shared/styles/classes";
import { joinClasses } from "@/shared/styles/join-classes";

export type BadgeTone =
  "neutral" | "hot" | "fire" | "acct" | "light" | "draft" | "scheduled" | "publishing" | "published" | "failed";

type BadgeProps = ComponentPropsWithoutRef<"span"> & { tone?: BadgeTone; status?: boolean };

export function Badge({ tone = "neutral", status, className, ...props }: BadgeProps): JSX.Element {
  return (
    <span
      {...props}
      className={joinClasses(
        classes.badge,
        status && classes.statusLabel,
        tone !== "neutral" && classes[tone],
        className,
      )}
    />
  );
}
