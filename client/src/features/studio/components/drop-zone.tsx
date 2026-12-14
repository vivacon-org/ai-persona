import { I18N_KEYS, tr } from "@/shared/i18n";
import type { State } from "@/shared/types";
import { useRef, useState } from "react";

export function DropZone({ busy, onFiles }: { busy: boolean; onFiles: (files: FileList | File[]) => void }) {
  const fileInputRef: import("react").RefObject<HTMLInputElement | null> = useRef<HTMLInputElement>(null);
  const [isDraggingOver, setIsDraggingOver]: State<boolean> = useState(false);
  return (
    <div
      className={"drop " + (isDraggingOver ? "over" : "")}
      role="button"
      tabIndex={0}
      onClick={() => fileInputRef.current?.click()}
      onKeyDown={(event) =>
        (event.key === "Enter" || event.key === " ") && (event.preventDefault(), fileInputRef.current?.click())
      }
      onDragOver={(event) => {
        event.preventDefault();
        setIsDraggingOver(true);
      }}
      onDragLeave={() => setIsDraggingOver(false)}
      onDrop={(event) => {
        event.preventDefault();
        setIsDraggingOver(false);
        if (event.dataTransfer.files.length) onFiles(event.dataTransfer.files);
      }}
    >
      {busy ? tr(I18N_KEYS.CONVERTING_AND_UPLOADING) : tr(I18N_KEYS.DROP_FLOW_IMAGES_VIDEOS)}
      <input
        ref={fileInputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp,video/mp4,video/quicktime"
        multiple
        hidden
        onChange={(event) => {
          if (event.target.files?.length) onFiles(event.target.files);
          event.target.value = "";
        }}
      />
    </div>
  );
}
