import classes from "@/shared/styles/classes";
import { joinClasses } from "@/shared/styles/join-classes";
import type { JSX } from "react";

export function NotificationBadge({
  children,
  inactive = false,
  label,
  className = "",
}: {
  children: number | string;
  inactive?: boolean;
  label?: string;
  className?: string;
}): JSX.Element {
  return (
    <span
      className={joinClasses(classes.notificationBadge, inactive && classes.inactive, className)}
      aria-label={label}
    >
      {children}
    </span>
  );
}
