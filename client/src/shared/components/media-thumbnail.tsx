import classes from "@/shared/styles/classes";
import { joinClasses } from "@/shared/styles/join-classes";
import { I18N_KEYS, tr } from "@/shared/i18n";
import { useContext, type ReactNode, type JSX } from "react";
import type { MediaSelection, PreviewMedia } from "@/shared/types";
import { MediaPopupContext } from "./media-popup-context";
import { MediaPoster } from "./media-poster";

export function MediaThumbnail({
  items,
  index,
  action,
  fixedSize = false,
  className = "",
  children,
}: MediaSelection & {
  className?: string;
  children?: ReactNode;
}): JSX.Element | null {
  const open: (selection: MediaSelection) => void = useContext(MediaPopupContext);
  const item: PreviewMedia | undefined = items[index];
  if (!item) return null;
  return (
    <button
      type="button"
      className={joinClasses(classes.imgButton, classes.mediaThumbnail, className)}
      aria-label={tr(I18N_KEYS.PREVIEW_VALUE1, { value1: item.label })}
      aria-haspopup="dialog"
      onKeyDown={(event) => {
        if (event.key === "Enter" || event.key === " ") event.stopPropagation();
      }}
      onClick={(event) => {
        event.stopPropagation();
        open({ items, index, fixedSize, ...(action ? { action } : {}) });
      }}
    >
      {children ?? <MediaPoster key={item.url ?? item.thumbnailUrl} item={item} />}
    </button>
  );
}
