import classes from "@/shared/styles/classes";
import type { ReactNode, JSX } from "react";
import { CloseButton } from "./close-button";

export function ModalHeader({
  heading,
  children,
  actions,
  onClose,
  closeLabel,
  closeDisabled,
}: {
  heading: ReactNode;
  children?: ReactNode;
  actions?: ReactNode;
  onClose: () => void;
  closeLabel?: string;
  closeDisabled?: boolean;
}): JSX.Element {
  return (
    <header className={classes.bar}>
      <h2>{heading}</h2>
      {children}
      <span className={classes.grow} />
      {actions}
      <CloseButton onClick={onClose} disabled={closeDisabled} {...(closeLabel ? { label: closeLabel } : {})} />
    </header>
  );
}
