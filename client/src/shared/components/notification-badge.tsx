import classes from "@/shared/styles/classes";
import { joinClasses } from "@/shared/styles/join-classes";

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
}) {
  return (
    <span
      className={joinClasses(classes.notificationBadge, inactive && classes.inactive, className)}
      aria-label={label}
    >
      {children}
    </span>
  );
}
