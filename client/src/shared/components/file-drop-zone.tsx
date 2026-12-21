import classes from "@/shared/styles/classes";
import { joinClasses } from "@/shared/styles/join-classes";
import { useRef, useState, type ReactNode, type RefObject, type JSX } from "react";
import type { State } from "@/shared/types";

export function FileDropZone({
  label,
  accept,
  multiple,
  disabled = false,
  onFiles,
  children,
}: {
  label?: string;
  accept: string;
  multiple?: boolean;
  disabled?: boolean;
  onFiles: (files: File[]) => void;
  children: ReactNode;
}): JSX.Element {
  const input: RefObject<HTMLInputElement | null> = useRef<HTMLInputElement>(null);
  const [over, setOver]: State<boolean> = useState(false);

  function receive(files: FileList | null) {
    if (disabled || !files?.length) return;
    onFiles(multiple ? Array.from(files) : Array.from(files).slice(0, 1));
  }

  return (
    <div
      className={over && !disabled ? joinClasses(classes.drop, classes.over) : classes.drop}
      role="button"
      tabIndex={disabled ? -1 : 0}
      aria-label={label}
      aria-disabled={disabled || undefined}
      onClick={() => !disabled && input.current?.click()}
      onKeyDown={(event) => {
        if (!disabled && (event.key === "Enter" || event.key === " ")) {
          event.preventDefault();
          input.current?.click();
        }
      }}
      onDragOver={(event) => {
        event.preventDefault();
        if (!disabled) setOver(true);
      }}
      onDragLeave={(event) => {
        if (!(event.relatedTarget instanceof Node) || !event.currentTarget.contains(event.relatedTarget))
          setOver(false);
      }}
      onDrop={(event) => {
        event.preventDefault();
        setOver(false);
        receive(event.dataTransfer.files);
      }}
    >
      {children}
      <input
        ref={input}
        type="file"
        accept={accept}
        multiple={multiple}
        disabled={disabled}
        hidden
        onClick={(event) => event.stopPropagation()}
        onChange={(event) => {
          receive(event.currentTarget.files);
          event.currentTarget.value = "";
        }}
      />
    </div>
  );
}
