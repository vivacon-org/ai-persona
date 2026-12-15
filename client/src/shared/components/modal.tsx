import { useEffect, useRef, type CSSProperties, type ReactNode, type RefObject } from "react";

export function Modal({
  title,
  onClose,
  children,
  wide,
  className,
  style,
  dismissible = true,
  onEscape = onClose,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
  wide?: boolean;
  className?: string;
  style?: CSSProperties;
  dismissible?: boolean;
  onEscape?: () => void;
}) {
  const box: RefObject<HTMLDivElement | null> = useRef<HTMLDivElement>(null);
  const escapeRef: RefObject<() => void> = useRef(onEscape);
  escapeRef.current = () => {
    if (dismissible) onEscape();
  };
  useEffect(() => {
    const previousFocus: HTMLElement | null = document.activeElement as HTMLElement | null;
    const firstAction: HTMLElement | null =
      box.current?.querySelector<HTMLElement>(
        "textarea:not(:disabled), input:not(:disabled), button:not(.close):not(:disabled)",
      ) ??
      box.current?.querySelector<HTMLElement>("button.close:not(:disabled)") ??
      null;
    (firstAction ?? box.current)?.focus();
    // Only the dialog on top reacts (a dialog can open another one, e.g. the compare view).
    const isTopModal: () => boolean = () => {
      const modals: Element[] = Array.from(document.querySelectorAll(".modal")).filter(
        (modal) => !modal.closest("[hidden]"),
      );
      return modals.at(-1) === box.current && !document.querySelector("dialog[open]");
    };
    const handleKeyDown: (event: KeyboardEvent) => false | void = (event: KeyboardEvent) =>
      event.key === "Escape" && isTopModal() && escapeRef.current();
    addEventListener("keydown", handleKeyDown);
    return () => {
      removeEventListener("keydown", handleKeyDown);
      previousFocus?.focus();
    };
  }, []);
  return (
    <div className="modal-bg" onClick={() => dismissible && onClose()}>
      <div
        ref={box}
        className={["modal", wide ? "wide" : "", className].filter(Boolean).join(" ")}
        style={style}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        tabIndex={-1}
        onClick={(event) => event.stopPropagation()}
      >
        {children}
      </div>
    </div>
  );
}
