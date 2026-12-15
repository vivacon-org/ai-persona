import "./notification-badge.scss";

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
      className={`notification-badge${inactive ? " inactive" : ""}${className ? ` ${className}` : ""}`}
      aria-label={label}
    >
      {children}
    </span>
  );
}
