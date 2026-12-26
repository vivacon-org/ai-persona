import classes from "@/shared/styles/classes";
import { joinClasses } from "@/shared/styles/join-classes";
import type { ReactNode, JSX } from "react";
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
  className,
}: {
  label: string;
  options: readonly FilterOption<Value>[];
  value: Value | null;
  onChange: (value: Value) => void;
  className?: string;
}): JSX.Element {
  return (
    <div className={joinClasses(classes.chips, classes.filters, className)} role="group" aria-label={label}>
      {options.map((option) => {
        const selected = option.value === value;
        return (
          <Button
            key={option.value}
            className={joinClasses(classes.chip, classes.action, selected ? classes.on : "", option.className)}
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
