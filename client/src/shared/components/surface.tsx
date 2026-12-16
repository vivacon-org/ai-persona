import classes from "@/shared/styles/classes";
import { joinClasses } from "@/shared/styles/join-classes";
import type { ComponentPropsWithoutRef } from "react";

export function Surface({
  as: Element = "div",
  className,
  ...props
}: ComponentPropsWithoutRef<"div"> & { as?: "div" | "section" | "p" }) {
  return <Element {...props} className={joinClasses(classes.panel, className)} />;
}

export function Card({ className, ...props }: ComponentPropsWithoutRef<"article">) {
  return <article {...props} className={joinClasses(classes.card, className)} />;
}

export function ListRow({ className, ...props }: ComponentPropsWithoutRef<"div">) {
  return <div {...props} className={joinClasses(classes.listRow, className)} />;
}
