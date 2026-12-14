import { createContext, useContext, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { isVideoFile, type MediaItem } from "@/shared/lib/media-item";
import { mediaUrl } from "@/shared/api/api";

export interface PreviewMedia extends MediaItem {
  label: string;
  originalUrl?: string;
}

interface MediaSelection {
  items: readonly PreviewMedia[];
  index: number;
  action?: { label: string; onChoose: (index: number) => void };
}

const MediaPopupContext = createContext<(selection: MediaSelection) => void>(() => {});

export function postPreviews(media: readonly MediaItem[], originalUrl?: string): PreviewMedia[] {
  return media.map((item, index) => ({
    ...item, label: `${item.type === "VIDEO" ? "Video" : "Image"} ${index + 1}`, ...(originalUrl ? { originalUrl } : {}),
  }));
}

export function resultPreview(file: string, label?: string): PreviewMedia {
  const video = isVideoFile(file);
  return { type: video ? "VIDEO" : "IMAGE", url: mediaUrl(file), thumbnailUrl: null, label: label ?? (video ? "Flow video" : "Flow image") };
}

export function publicationPreviews(ids: readonly string[], fileOf: (id: string) => string | undefined) {
  return ids.flatMap((id, index) => {
    const file = fileOf(id);
    return file ? [{ id, ...resultPreview(file, `post media ${index + 1}`) }] : [];
  });
}

export function MediaPopupProvider({ children }: { children: ReactNode }) {
  const [selection, setSelection] = useState<MediaSelection | null>(null);
  return (
    <MediaPopupContext.Provider value={setSelection}>
      {children}
      {selection && <MediaPopup selection={selection} onClose={() => setSelection(null)} />}
    </MediaPopupContext.Provider>
  );
}

export function MediaThumbnail({ items, index, action, className = "", children }: MediaSelection & {
  className?: string;
  children?: ReactNode;
}) {
  const open = useContext(MediaPopupContext);
  const item = items[index];
  if (!item) return null;
  return (
    <button type="button" className={`img-button media-thumbnail ${className}`} aria-label={`Preview ${item.label}`}
      aria-haspopup="dialog"
      onKeyDown={(event) => {
        if (event.key === "Enter" || event.key === " ") event.stopPropagation();
      }}
      onClick={(event) => {
        event.stopPropagation();
        open({ items, index, ...(action ? { action } : {}) });
      }}>
      {children ?? <MediaPoster key={item.url ?? item.thumbnailUrl} item={item} />}
    </button>
  );
}

function MediaPoster({ item }: { item: PreviewMedia }) {
  const [failed, setFailed] = useState(false);
  const poster = item.type === "VIDEO" ? item.thumbnailUrl : item.url ?? item.thumbnailUrl;
  return (
    <span className="media-poster">
      {!failed && poster ? <img src={poster} alt="" loading="lazy" referrerPolicy="no-referrer" onError={() => setFailed(true)} />
        : !failed && item.type === "VIDEO" && item.url ? <video src={item.url} muted playsInline preload="metadata" onError={() => setFailed(true)} />
        : <span className="expired">No preview</span>}
      {item.type === "VIDEO" && <span className="media-play" aria-hidden="true">▶</span>}
    </span>
  );
}

function MediaPopup({ selection, onClose }: { selection: MediaSelection; onClose: () => void }) {
  const { items, action } = selection;
  const [index, setIndex] = useState(selection.index);
  const dialog = useRef<HTMLDialogElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    const element = dialog.current!;
    element.showModal();
    closeButton.current?.focus();
    return () => element.close();
  }, []);

  const item = items[index];
  if (!item) return null;
  const move = (offset: number) => setIndex((current) => (current + offset + items.length) % items.length);
  return (
    <dialog ref={dialog} className="media-popup" aria-label="Media preview" onCancel={(event) => { event.preventDefault(); onClose(); }}
      onClick={(event) => { if (event.target === event.currentTarget) onClose(); }}
      onKeyDown={(event) => {
        event.stopPropagation();
        if (items.length < 2 || event.target instanceof HTMLVideoElement) return;
        if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
          event.preventDefault();
          move(event.key === "ArrowLeft" ? -1 : 1);
        }
      }}>
      <div className="media-popup-content">
        <header className="bar">
          <span className="grow" aria-live="polite">{item.label}{items.length > 1 && ` · ${index + 1} of ${items.length}`}</span>
          {action && <button type="button" onClick={() => { onClose(); action.onChoose(index); }}>{action.label}</button>}
          <button ref={closeButton} type="button" onClick={onClose} aria-label="Close media preview">×</button>
        </header>
        <div className="media-popup-stage">
          {items.length > 1 && <button type="button" className="media-popup-prev" onClick={() => move(-1)} aria-label="Previous media">‹</button>}
          <PopupMedia key={index} item={item} />
          {items.length > 1 && <button type="button" className="media-popup-next" onClick={() => move(1)} aria-label="Next media">›</button>}
        </div>
      </div>
    </dialog>
  );
}

function PopupMedia({ item }: { item: PreviewMedia }) {
  const [videoFailed, setVideoFailed] = useState(false);
  const [imageFailed, setImageFailed] = useState(false);
  const { type, url, thumbnailUrl, label, originalUrl } = item;
  if (!videoFailed && type === "VIDEO" && url) {
    return <video src={url} poster={thumbnailUrl ?? undefined} controls muted playsInline preload="metadata" aria-label={label} onError={() => setVideoFailed(true)} />;
  }
  const photo = type === "VIDEO" ? thumbnailUrl : url ?? thumbnailUrl;
  return (
    <div className="media-popup-fallback">
      {!imageFailed && photo ? <img src={photo} alt={label} referrerPolicy="no-referrer" onError={() => setImageFailed(true)} />
        : <p>Media unavailable.</p>}
      {originalUrl && (type === "VIDEO" || imageFailed || !photo) && (
        <a className="button" href={originalUrl} target="_blank" rel="noreferrer">Open original</a>
      )}
    </div>
  );
}
