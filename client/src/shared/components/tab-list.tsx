import classes from "@/shared/styles/classes";
import { joinClasses } from "@/shared/styles/join-classes";
import type { KeyboardEvent, ReactNode, JSX } from "react";
import { Button } from "./button";

type TabOption<Value extends string> = { value: Value; label: ReactNode };

export function TabList<Value extends string>({
  id,
  label,
  options,
  value,
  disabled = false,
  className,
  onChange,
}: {
  id: string;
  label: string;
  options: readonly TabOption<Value>[];
  value: Value;
  disabled?: boolean;
  className?: string;
  onChange: (value: Value) => void;
}): JSX.Element {
  function handleKey(event: KeyboardEvent<HTMLButtonElement>, index: number): void {
    const length: number = options.length;
    if (length < 2) return;
    let nextIndex: number;
    switch (event.key) {
      case "ArrowLeft":
        nextIndex = (index + length - 1) % length;
        break;
      case "ArrowRight":
        nextIndex = (index + 1) % length;
        break;
      case "Home":
        nextIndex = 0;
        break;
      case "End":
        nextIndex = length - 1;
        break;
      default:
        return;
    }
    const next: TabOption<Value> = options[nextIndex]!;
    event.preventDefault();
    onChange(next.value);
    document.getElementById(`${id}-${next.value}-tab`)?.focus();
  }

  return (
    <div className={joinClasses(classes.chips, classes.filters, className)} role="tablist" aria-label={label}>
      {options.map((option, index) => {
        const selected: boolean = option.value === value;
        return (
          <Button
            key={option.value}
            id={`${id}-${option.value}-tab`}
            role="tab"
            aria-controls={`${id}-${option.value}-panel`}
            aria-selected={selected}
            disabled={disabled}
            tabIndex={selected && !disabled ? 0 : -1}
            className={joinClasses(classes.chip, classes.action, selected && classes.on)}
            onClick={() => onChange(option.value)}
            onKeyDown={(event) => handleKey(event, index)}
          >
            {option.label}
          </Button>
        );
      })}
    </div>
  );
}
