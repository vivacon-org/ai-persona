import type { ReactNode } from "react";
import "./comparison-grid.scss";

export function ComparisonGrid({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={className ? `compare ${className}` : "compare"}>{children}</div>;
}
