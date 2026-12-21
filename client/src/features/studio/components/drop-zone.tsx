import { FileDropZone } from "@/shared/components";
import { I18N_KEYS, tr } from "@/shared/i18n";
import type { JSX } from "react";

export function DropZone({
  busy,
  onFiles,
}: {
  busy: boolean;
  onFiles: (files: FileList | File[]) => void;
}): JSX.Element {
  return (
    <FileDropZone accept="image/png,image/jpeg,image/webp,video/mp4,video/quicktime" multiple onFiles={onFiles}>
      {busy ? tr(I18N_KEYS.CONVERTING_AND_UPLOADING) : tr(I18N_KEYS.DROP_FLOW_IMAGES_VIDEOS)}
    </FileDropZone>
  );
}
