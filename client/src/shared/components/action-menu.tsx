import classes from "@/shared/styles/classes";
import { useEffect, useId, useRef, useState, type KeyboardEvent, type RefObject, type JSX } from "react";
import type { State } from "@/shared/types";
import { Button } from "./button";
import { Icon } from "./icons";

export type MenuAction = {
  label: string;
  onSelect: () => void;
  danger?: boolean;
  /** Why it cannot be used now: the action is off and this is shown under it. */
  unavailable?: string | null;
};

/** A "⋯" button with the actions that are needed too rarely for a button of their own. */
export function ActionMenu({
  label,
  actions,
  disabled = false,
}: {
  /** What the button is for, for screen readers, e.g. "More for Anna". */
  label: string;
  actions: readonly MenuAction[];
  disabled?: boolean;
}): JSX.Element {
  const id: string = useId();
  const root: RefObject<HTMLDivElement | null> = useRef<HTMLDivElement>(null);
  const trigger: RefObject<HTMLButtonElement | null> = useRef<HTMLButtonElement>(null);
  const [open, setOpen]: State<boolean> = useState(false);
  const items = (): HTMLButtonElement[] => [
    ...(root.current?.querySelectorAll<HTMLButtonElement>("[role=menuitem]:not(:disabled)") ?? []),
  ];

  useEffect(() => {
    if (!open) return;
    items()[0]?.focus();
    function dismissOutside(event: PointerEvent): void {
      if (event.target instanceof Node && !root.current?.contains(event.target)) setOpen(false);
    }
    document.addEventListener("pointerdown", dismissOutside);
    return () => document.removeEventListener("pointerdown", dismissOutside);
  }, [open]);

  function close(): void {
    setOpen(false);
    trigger.current?.focus();
  }

  function handleKey(event: KeyboardEvent<HTMLDivElement>): void {
    if (!open) return;
    const all: HTMLButtonElement[] = items();
    const at: number = all.findIndex((item) => item === document.activeElement);
    const next: Record<string, number> = {
      ArrowDown: (at + 1) % all.length,
      ArrowUp: (at - 1 + all.length) % all.length,
      Home: 0,
      End: all.length - 1,
    };
    const target: number | undefined = next[event.key];
    if (target !== undefined) {
      event.preventDefault();
      all[target]?.focus();
    } else if (event.key === "Escape") {
      event.stopPropagation();
      close();
    } else if (event.key === "Tab") setOpen(false);
  }

  return (
    <div className={classes.actionMenu} ref={root} onKeyDown={handleKey}>
      <button
        type="button"
        ref={trigger}
        className={classes.actionMenuTrigger}
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        disabled={disabled}
        onClick={() => setOpen(!open)}
      >
        <Icon name="more" />
      </button>
      {open && (
        <div id={id} className={classes.actionMenuItems} role="menu" aria-label={label}>
          {actions.map((action) => (
            <Button
              key={action.label}
              role="menuitem"
              variant={action.danger ? "danger-quiet" : "quiet"}
              disabled={Boolean(action.unavailable)}
              onClick={() => {
                close();
                action.onSelect();
              }}
            >
              {action.label}
            </Button>
          ))}
          {actions.map((action) => action.unavailable && <small key={action.label}>{action.unavailable}</small>)}
        </div>
      )}
    </div>
  );
}
