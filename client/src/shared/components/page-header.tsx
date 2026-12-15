import type { ReactNode } from "react";

export function PageHeader({
  title,
  description,
  children,
}: {
  title: string;
  description?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <header className="bar">
      <h1>{title}</h1>
      {description && <span className="muted">{description}</span>}
      {children && (
        <>
          <span className="grow" />
          {children}
        </>
      )}
    </header>
  );
}
