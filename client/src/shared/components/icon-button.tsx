import classes from "@/shared/styles/classes";
import { joinClasses } from "@/shared/styles/join-classes";
import type { ComponentPropsWithRef, JSX } from "react";

export type IconButtonSize = "sm" | "md" | "lg";

type IconButtonCommon = {
  size?: IconButtonSize;
  /** Translucent dark circular style for controls floating directly over photos/videos. */
  overlay?: boolean;
};

export type IconButtonProps = ComponentPropsWithRef<"button"> & IconButtonCommon;
export type IconButtonLinkProps = ComponentPropsWithRef<"a"> & IconButtonCommon & { href: string };

function iconButtonClass(size: IconButtonSize, overlay: boolean, className?: string): string {
  return joinClasses(
    classes.iconButton,
    size === "sm" && classes.iconButtonSm,
    size === "lg" && classes.iconButtonLg,
    overlay && classes.iconButtonOverlay,
    className,
  );
}

/** Single circular icon-only button used across the entire app. */
export function IconButton({
  size = "md",
  overlay = false,
  className,
  type = "button",
  ...props
}: IconButtonProps): JSX.Element {
  return <button {...props} type={type} className={iconButtonClass(size, overlay, className)} />;
}

/** Link variant of IconButton (e.g. external icon-only links). */
export function IconButtonLink({
  size = "md",
  overlay = false,
  className,
  ...props
}: IconButtonLinkProps): JSX.Element {
  return <a {...props} className={iconButtonClass(size, overlay, className)} />;
}
