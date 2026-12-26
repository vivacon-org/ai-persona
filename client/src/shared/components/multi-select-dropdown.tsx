import classes from "@/shared/styles/classes";
import { useEffect, useId, useRef, useState, type JSX, type KeyboardEvent, type RefObject } from "react";
import { IconButton } from "./icon-button";
import { Icon } from "./icons";

export type MultiSelectOption<Value extends string> = {
  value: Value;
  label: string;
};

export type MultiSelectDropdownProps<Value extends string> = {
  label: string;
  placeholder: string;
  emptyText: string;
  options: readonly MultiSelectOption<Value>[];
  values: readonly Value[];
  onChange: (values: Value[]) => void;
};

/** Searchable multi-choice autocomplete dropdown. Selected items stay toggleable while the menu stays open. */
export function MultiSelectDropdown<Value extends string>({
  label,
  placeholder,
  emptyText,
  options,
  values,
  onChange,
}: MultiSelectDropdownProps<Value>): JSX.Element {
  const listId = useId();
  const root: RefObject<HTMLDivElement | null> = useRef<HTMLDivElement>(null);
  const inputRef: RefObject<HTMLInputElement | null> = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);

  const needle = query.trim().replace(/^@+/, "").toLocaleLowerCase();
  const filtered = needle
    ? options.filter((option) => option.label.replace(/^@+/, "").toLocaleLowerCase().includes(needle))
    : options;
  const clampedActive = filtered.length ? Math.min(activeIndex, filtered.length - 1) : -1;

  useEffect(() => {
    if (!open) return;
    function dismissOutside(event: PointerEvent): void {
      if (event.target instanceof Node && !root.current?.contains(event.target)) {
        setOpen(false);
        setQuery("");
      }
    }
    document.addEventListener("pointerdown", dismissOutside);
    return () => document.removeEventListener("pointerdown", dismissOutside);
  }, [open]);

  function toggle(value: Value): void {
    const next = values.includes(value) ? values.filter((item) => item !== value) : [...values, value];
    onChange(next);
  }

  function handleKeyDown(event: KeyboardEvent<HTMLInputElement>): void {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      if (!open) {
        setOpen(true);
        setActiveIndex(0);
      } else if (filtered.length) {
        setActiveIndex((clampedActive + 1) % filtered.length);
      }
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      if (!open) {
        setOpen(true);
        setActiveIndex(Math.max(0, filtered.length - 1));
      } else if (filtered.length) {
        setActiveIndex((clampedActive - 1 + filtered.length) % filtered.length);
      }
    } else if (event.key === "Enter" && open && clampedActive >= 0) {
      const option = filtered[clampedActive];
      if (option) {
        event.preventDefault();
        toggle(option.value);
      }
    } else if (event.key === "Escape" && open) {
      event.stopPropagation();
      setOpen(false);
      setQuery("");
    }
  }

  return (
    <div className={classes.multiSelect} ref={root}>
      <div className={classes.multiSelectField}>
        <input
          ref={inputRef}
          type="text"
          className={classes.multiSelectInput}
          role="combobox"
          aria-autocomplete="list"
          aria-label={label}
          aria-expanded={open}
          aria-controls={listId}
          aria-activedescendant={open && clampedActive >= 0 ? `${listId}-${clampedActive}` : undefined}
          placeholder={placeholder}
          value={query}
          onFocus={() => setOpen(true)}
          onChange={(event) => {
            setQuery(event.target.value);
            setOpen(true);
            setActiveIndex(0);
          }}
          onKeyDown={handleKeyDown}
        />
        <IconButton
          size="sm"
          className={classes.multiSelectToggle}
          tabIndex={-1}
          aria-label={label}
          aria-expanded={open}
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => {
            if (open) {
              setOpen(false);
              setQuery("");
            } else {
              inputRef.current?.focus();
              setOpen(true);
            }
          }}
        >
          <Icon name="chevron-down" size={14} />
        </IconButton>
      </div>
      <ul
        id={listId}
        className={classes.dropdownMenu}
        role="listbox"
        aria-multiselectable="true"
        aria-label={label}
        hidden={!open}
      >
        {filtered.length === 0 ? (
          <li className={classes.dropdownMenuEmpty} role="presentation">
            {emptyText}
          </li>
        ) : (
          filtered.map((option, index) => {
            const selected = values.includes(option.value);
            return (
              <li
                key={option.value}
                id={`${listId}-${index}`}
                role="option"
                aria-selected={selected}
                data-active={index === clampedActive}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => toggle(option.value)}
              >
                <span>{option.label}</span>
                {selected && <Icon name="check" size={14} />}
              </li>
            );
          })
        )}
      </ul>
    </div>
  );
}
