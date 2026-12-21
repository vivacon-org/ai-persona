import classes from "@/shared/styles/classes";
import { joinClasses } from "@/shared/styles/join-classes";
import { I18N_KEYS, tr } from "@/shared/i18n";
import type { State, MediaSelection, PreviewMedia } from "@/shared/types";
import { useLayoutEffect, useRef, useState, type JSX, type RefObject } from "react";
import { PopupMedia } from "./popup-media";

export function MediaPopup({
  selection,
  onClose,
}: {
  selection: MediaSelection;
  onClose: () => void;
}): JSX.Element | null {
  const { items, action }: MediaSelection = selection;
  const [index, setIndex]: State<number> = useState(selection.index);
  const dialog: RefObject<HTMLDialogElement | null> = useRef<HTMLDialogElement>(null);
  const closeButton: RefObject<HTMLButtonElement | null> = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    const element: HTMLDialogElement = dialog.current!;
    element.showModal();
    closeButton.current?.focus();
    return () => element.close();
  }, []);

  const item: PreviewMedia | undefined = items[index];
  if (!item) return null;
  const move: (offset: number) => void = (offset: number) =>
    setIndex((current) => (current + offset + items.length) % items.length);
  return (
    <dialog
      ref={dialog}
      className={joinClasses(classes.mediaPopup, selection.fixedSize ? classes.fixedFrame : "")}
      aria-label={tr(I18N_KEYS.MEDIA_PREVIEW)}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
      onKeyDown={(event) => {
        event.stopPropagation();
        if (items.length < 2 || event.target instanceof HTMLVideoElement) return;
        if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
          event.preventDefault();
          move(event.key === "ArrowLeft" ? -1 : 1);
        }
      }}
    >
      <div className={classes.mediaPopupContent}>
        <header className={classes.bar}>
          <span className={classes.grow} aria-live="polite">
            {item.label}
            {items.length > 1 && " " + tr(I18N_KEYS.VALUE1_OF_VALUE2, { value1: index + 1, value2: items.length })}
          </span>
          {action && (
            <button
              type="button"
              onClick={() => {
                onClose();
                action.onChoose(index);
              }}
            >
              {action.label}
            </button>
          )}
          <button ref={closeButton} type="button" onClick={onClose} aria-label={tr(I18N_KEYS.CLOSE_MEDIA_PREVIEW)}>
            ×
          </button>
        </header>
        <div className={classes.mediaPopupStage}>
          {items.length > 1 && (
            <button
              type="button"
              className={classes.mediaPopupPrev}
              onClick={() => move(-1)}
              aria-label={tr(I18N_KEYS.PREVIOUS_MEDIA)}
            >
              ‹
            </button>
          )}
          <PopupMedia key={index} item={item} />
          {items.length > 1 && (
            <button
              type="button"
              className={classes.mediaPopupNext}
              onClick={() => move(1)}
              aria-label={tr(I18N_KEYS.NEXT_MEDIA)}
            >
              ›
            </button>
          )}
        </div>
      </div>
    </dialog>
  );
}
