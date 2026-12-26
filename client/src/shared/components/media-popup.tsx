import classes from "@/shared/styles/classes";
import { joinClasses } from "@/shared/styles/join-classes";
import { I18N_KEYS, tr } from "@/shared/i18n";
import type { State, MediaSelection, PreviewMedia } from "@/shared/types";
import { useLayoutEffect, useRef, useState, type JSX, type RefObject } from "react";
import { Button } from "./button";
import { CloseButton } from "./close-button";
import { IconButton } from "./icon-button";
import { Icon } from "./icons";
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
      aria-label={item.label || tr(I18N_KEYS.MEDIA_PREVIEW)}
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
        <div className={classes.mediaPopupStage}>
          {items.length > 1 && (
            <span className={joinClasses(classes.counter, classes.mediaPopupCounter)} aria-live="polite">
              {index + 1}/{items.length}
            </span>
          )}
          <CloseButton
            buttonRef={closeButton}
            overlay
            className={classes.mediaPopupClose}
            onClick={onClose}
            label={tr(I18N_KEYS.CLOSE_MEDIA_PREVIEW)}
          />
          {items.length > 1 && (
            <IconButton
              size="lg"
              overlay
              className={joinClasses(classes.mediaNav, classes.prev)}
              onClick={() => move(-1)}
              aria-label={tr(I18N_KEYS.PREVIOUS_MEDIA)}
            >
              <Icon name="chevron-left" size={22} />
            </IconButton>
          )}
          <PopupMedia key={index} item={item} />
          {items.length > 1 && (
            <IconButton
              size="lg"
              overlay
              className={joinClasses(classes.mediaNav, classes.next)}
              onClick={() => move(1)}
              aria-label={tr(I18N_KEYS.NEXT_MEDIA)}
            >
              <Icon name="chevron-right" size={22} />
            </IconButton>
          )}
          {action && (
            <Button
              variant="primary"
              className={classes.mediaPopupAction}
              onClick={() => {
                onClose();
                action.onChoose(index);
              }}
            >
              {action.label}
            </Button>
          )}
        </div>
      </div>
    </dialog>
  );
}
