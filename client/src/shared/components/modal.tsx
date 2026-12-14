import { useEffect, useRef, type ReactNode } from "react";

export function Modal({
  title,
  onClose,
  children,
  wide,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
  wide?: boolean;
}) {
  const box: import("react").RefObject<HTMLDivElement | null> = useRef<HTMLDivElement>(null);
  const closeRef: import("react").RefObject<() => void> = useRef(onClose);
  closeRef.current = onClose; // the latest handler, without re-running the effect (that would steal focus)
  useEffect(() => {
    const previousFocus: HTMLElement | null = document.activeElement as HTMLElement | null;
    box.current
      ?.querySelector<HTMLElement>("textarea:not(:disabled), input:not(:disabled), button:not(.close)")
      ?.focus();
    // Only the dialog on top reacts (a dialog can open another one, e.g. the compare view).
    const isTopModal: () => boolean = () => {
      const modals: NodeListOf<Element> = document.querySelectorAll(".modal");
      return modals[modals.length - 1] === box.current;
    };
    const handleKeyDown: (event: KeyboardEvent) => false | void = (event: KeyboardEvent) =>
      event.key === "Escape" && isTopModal() && closeRef.current();
    addEventListener("keydown", handleKeyDown);
    return () => {
      removeEventListener("keydown", handleKeyDown);
      previousFocus?.focus();
    };
  }, []);
  return (
    <div className="modal-bg" onClick={() => closeRef.current()}>
      <div
        ref={box}
        className={"modal" + (wide ? " wide" : "")}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        onClick={(event) => event.stopPropagation()}
      >
        {children}
      </div>
    </div>
  );
}
