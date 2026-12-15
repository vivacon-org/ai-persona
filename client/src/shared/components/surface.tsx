import type { ComponentPropsWithoutRef } from "react";

export function Surface({
  as: Element = "div",
  className,
  ...props
}: ComponentPropsWithoutRef<"div"> & { as?: "div" | "section" | "p" }) {
  return <Element {...props} className={className ? `panel ${className}` : "panel"} />;
}

export function Card({ className, ...props }: ComponentPropsWithoutRef<"article">) {
  return <article {...props} className={className ? `card ${className}` : "card"} />;
}

export function ListRow({ className, ...props }: ComponentPropsWithoutRef<"div">) {
  return <div {...props} className={className ? `list-row ${className}` : "list-row"} />;
}
