import classes from "@/shared/styles/classes";
import type { ReactNode, JSX } from "react";

export function PageHeader({
  title,
  description,
  children,
}: {
  title: string;
  description?: ReactNode;
  children?: ReactNode;
}): JSX.Element {
  return (
    <header className={classes.bar}>
      <h1>{title}</h1>
      {description && <span className={classes.muted}>{description}</span>}
      {children && (
        <>
          <span className={classes.grow} />
          {children}
        </>
      )}
    </header>
  );
}
