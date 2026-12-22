import classes from "@/shared/styles/classes";
import { useEffect, useId, useRef, useState, type KeyboardEvent, type RefObject, type JSX } from "react";
import type { State } from "@/shared/types";
import { Icon } from "./icons";

export type AppDropdownOption<Value extends string> = {
  value: Value;
  label: string;
  compactLabel?: string;
  icon?: string;
  /** One letter in a coloured circle, instead of an icon. */
  initial?: string;
  lang?: string;
};

export type AppDropdownProps<Value extends string> = {
  label: string;
  icon?: string;
  options: readonly AppDropdownOption<Value>[];
  value: Value;
  onChange: (value: Value) => void;
};

export function AppDropdown<Value extends string>({
  label,
  icon,
  options,
  value,
  onChange,
}: AppDropdownProps<Value>): JSX.Element {
  const id: string = useId();
  const root: RefObject<HTMLDivElement | null> = useRef<HTMLDivElement>(null);
  const [activeIndex, setActiveIndex]: State<number | null> = useState<number | null>(null);
  const open: boolean = activeIndex !== null;
  const selectedIndex: number = options.findIndex((option) => option.value === value);
  const selected: AppDropdownOption<Value> | undefined = options[selectedIndex];
  const selectedIcon: string | undefined = selected?.icon ?? icon;

  useEffect(() => {
    if (!open) return;
    function dismissOutside(event: PointerEvent) {
      if (event.target instanceof Node && !root.current?.contains(event.target)) setActiveIndex(null);
    }
    document.addEventListener("pointerdown", dismissOutside);
    return () => document.removeEventListener("pointerdown", dismissOutside);
  }, [open]);

  useEffect(() => {
    if (activeIndex !== null) document.getElementById(`${id}-${activeIndex}`)?.scrollIntoView?.({ block: "nearest" });
  }, [activeIndex, id]);

  function choose(index: number) {
    const option: AppDropdownOption<Value> | undefined = options[index];
    setActiveIndex(null);
    if (option && option.value !== value) onChange(option.value);
  }

  function handleKey(event: KeyboardEvent<HTMLButtonElement>) {
    const last: number = options.length - 1;
    switch (event.key) {
      case "ArrowDown":
      case "ArrowUp": {
        event.preventDefault();
        const step: number = event.key === "ArrowDown" ? 1 : -1;
        setActiveIndex(
          activeIndex === null ? Math.max(0, selectedIndex) : Math.max(0, Math.min(last, activeIndex + step)),
        );
        break;
      }
      case "Home":
      case "End":
        event.preventDefault();
        setActiveIndex(event.key === "Home" ? 0 : last);
        break;
      case "Enter":
      case " ":
        if (activeIndex !== null) {
          event.preventDefault();
          choose(activeIndex);
        }
        break;
      case "Escape":
        if (open) {
          event.stopPropagation();
          setActiveIndex(null);
        }
        break;
      default:
        if (event.key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey) {
          const text: string = event.key.toLocaleLowerCase();
          const match: number = options.findIndex((option) => option.label.toLocaleLowerCase().startsWith(text));
          if (match >= 0) {
            event.preventDefault();
            setActiveIndex(match);
          }
        }
    }
  }

  return (
    <div className={classes.appDropdown} ref={root}>
      <button
        type="button"
        className={classes.appDropdownTrigger}
        role="combobox"
        aria-label={label}
        aria-describedby={`${id}-value`}
        aria-expanded={open}
        aria-controls={id}
        aria-activedescendant={activeIndex === null ? undefined : `${id}-${activeIndex}`}
        title={selected?.label}
        disabled={!options.length}
        onClick={(event) => {
          event.currentTarget.focus();
          setActiveIndex(open ? null : Math.max(0, selectedIndex));
        }}
        onBlur={() => setActiveIndex(null)}
        onKeyDown={handleKey}
      >
        {selected?.initial ? (
          <i className={classes.appDropdownInitial} data-initial={selected.initial} />
        ) : (
          selectedIcon && <Icon name={selectedIcon} size={16} />
        )}
        <span id={`${id}-value`} className={classes.appDropdownValue} lang={selected?.lang}>
          {selected?.label ?? label}
        </span>
        {selected?.compactLabel && (
          <span className={classes.appDropdownCompact} aria-hidden="true">
            {selected.compactLabel}
          </span>
        )}
        <span className={classes.appDropdownChevron}>
          <Icon name="chevron-down" size={14} />
        </span>
      </button>
      <ul id={id} className={classes.appDropdownOptions} role="listbox" aria-label={label} hidden={!open}>
        {options.map((option, index) => (
          <li
            key={option.value}
            id={`${id}-${index}`}
            role="option"
            aria-selected={index === selectedIndex}
            data-active={index === activeIndex}
            lang={option.lang}
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => choose(index)}
          >
            {option.initial && <i className={classes.appDropdownInitial} data-initial={option.initial} />}
            {option.icon && <Icon name={option.icon} size={16} />}
            <span>{option.label}</span>
            {index === selectedIndex && <Icon name="check" size={14} />}
          </li>
        ))}
      </ul>
    </div>
  );
}
