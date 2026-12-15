import type { ComponentPropsWithoutRef } from "react";

type ButtonVariant = "default" | "primary" | "danger" | "danger-quiet" | "quiet" | "link" | "close";
type ButtonProps = ComponentPropsWithoutRef<"button"> & { variant?: ButtonVariant };

export function Button({ variant = "default", className, type = "button", ...props }: ButtonProps) {
  const style: string = variant === "default" ? "" : variant === "danger-quiet" ? "danger quiet" : variant;
  const classes: string = [style, className].filter(Boolean).join(" ");
  return <button {...props} type={type} className={classes || undefined} />;
}

type ButtonLinkProps = ComponentPropsWithoutRef<"a"> & { href: string; primary?: boolean };

export function ButtonLink({ className, primary, ...props }: ButtonLinkProps) {
  return <a {...props} className={["button", primary ? "primary" : "", className].filter(Boolean).join(" ")} />;
}
