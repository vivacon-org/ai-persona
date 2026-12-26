import classes from "@/shared/styles/classes";
import { joinClasses } from "@/shared/styles/join-classes";
import { I18N_KEYS, tr } from "@/shared/i18n";
import { IconButton, type IconButtonSize } from "./icon-button";
import type { JSX, MouseEvent, Ref } from "react";

export function CloseButton({
  onClick,
  label = tr(I18N_KEYS.CLOSE),
  disabled,
  size = "md",
  overlay = false,
  className,
  buttonRef,
  title,
}: {
  onClick: (event: MouseEvent<HTMLButtonElement>) => void;
  label?: string;
  disabled?: boolean | undefined;
  size?: IconButtonSize;
  overlay?: boolean;
  className?: string;
  buttonRef?: Ref<HTMLButtonElement>;
  title?: string;
}): JSX.Element {
  return (
    <IconButton
      ref={buttonRef}
      size={size}
      overlay={overlay}
      className={joinClasses(classes.close, className)}
      onClick={onClick}
      aria-label={label}
      title={title}
      disabled={disabled}
    >
      ✕
    </IconButton>
  );
}
