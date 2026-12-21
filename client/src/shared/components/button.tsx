import classes from "@/shared/styles/classes";
import { joinClasses } from "@/shared/styles/join-classes";
import type { ComponentPropsWithoutRef, JSX } from "react";

type ButtonVariant = "default" | "primary" | "danger" | "danger-quiet" | "quiet" | "link" | "close";
type ButtonProps = ComponentPropsWithoutRef<"button"> & { variant?: ButtonVariant };

export function Button({ variant = "default", className, type = "button", ...props }: ButtonProps): JSX.Element {
  const style: string =
    variant === "default"
      ? ""
      : variant === "danger-quiet"
        ? joinClasses(classes.danger, classes.quiet)
        : classes[variant];
  return <button {...props} type={type} className={joinClasses(style, className) || undefined} />;
}

type ButtonLinkProps = ComponentPropsWithoutRef<"a"> & { href: string; primary?: boolean };

export function ButtonLink({ className, primary, ...props }: ButtonLinkProps): JSX.Element {
  return <a {...props} className={joinClasses(classes.button, primary && classes.primary, className)} />;
}
