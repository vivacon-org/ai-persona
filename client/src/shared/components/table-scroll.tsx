import classes from "@/shared/styles/classes";
import { joinClasses } from "@/shared/styles/join-classes";
import type { ReactNode } from "react";

export function TableScroll({
  label,
  children,
  className,
}: {
  label: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={joinClasses(classes.tableScroll, className)} role="region" aria-label={label} tabIndex={0}>
      {children}
    </div>
  );
}
