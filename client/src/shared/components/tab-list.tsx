import type { KeyboardEvent, ReactNode } from "react";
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
}) {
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
    <div className={className ? `chips filters ${className}` : "chips filters"} role="tablist" aria-label={label}>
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
            className={selected ? "chip action on" : "chip action"}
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
