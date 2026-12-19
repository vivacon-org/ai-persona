import classes from "@/shared/styles/classes";
import { joinClasses } from "@/shared/styles/join-classes";
import type { ReactNode } from "react";

export function ComparisonGrid({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={joinClasses(classes.compare, className)}>{children}</div>;
}
