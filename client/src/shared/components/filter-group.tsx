import type { ReactNode } from "react";
import { Button } from "./button";
import { NotificationBadge } from "./notification-badge";

export type FilterOption<Value extends string> = {
  value: Value;
  label: ReactNode;
  count?: number;
  className?: string;
};

export function FilterGroup<Value extends string>({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: readonly FilterOption<Value>[];
  value: Value | null;
  onChange: (value: Value) => void;
}) {
  return (
    <div className="chips filters" role="group" aria-label={label}>
      {options.map((option) => {
        const selected: boolean = option.value === value;
        return (
          <Button
            key={option.value}
            className={["chip action", selected ? "on" : "", option.className].filter(Boolean).join(" ")}
            aria-pressed={selected}
            onClick={() => onChange(option.value)}
          >
            {option.label}
            {option.count !== undefined && <NotificationBadge inactive={!selected}>{option.count}</NotificationBadge>}
          </Button>
        );
      })}
    </div>
  );
}
