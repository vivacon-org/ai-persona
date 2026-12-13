import { useEffect, useRef, useState, type ReactNode } from "react";
import { imageUrlOf, isVideoFile, type MediaItem } from "@/shared/lib/media-item";
import { mediaUrl } from "../api/api";

/** A stored Flow result: a video plays (muted, with controls), an image shows as an image. */
export function ResultMedia({ file, alt = "" }: { file: string; alt?: string }) {
  return isVideoFile(file)
    ? <video src={mediaUrl(file)} controls muted playsInline loop preload="metadata" aria-label={alt || "Flow video"} />
    : <img src={mediaUrl(file)} alt={alt} />;
}

/** Shows every image of a post; videos play when Meta gives the file, else the thumbnail links to Instagram. */
export function MediaViewer({ media, permalink, index, onIndex }: {
  media: MediaItem[]; permalink: string; index: number; onIndex: (index: number) => void;
}) {
  const item = media[index];
  if (!item) return <div className="media empty">No preview</div>;
  return (
    <div className="media">
      {item.type === "VIDEO" && item.url ? (
        <video src={item.url} poster={item.thumbnailUrl ?? undefined} controls muted playsInline preload="none" />
      ) : item.type === "VIDEO" ? (
        <a href={permalink} target="_blank" rel="noreferrer" className="video-link">
          {item.thumbnailUrl && <img src={item.thumbnailUrl} referrerPolicy="no-referrer" loading="lazy" />}
          <span>▶ Play on Instagram</span>
        </a>
      ) : (
        <img src={item.url ?? item.thumbnailUrl ?? ""} alt={`Image ${index + 1} of the post`} referrerPolicy="no-referrer" loading="lazy" />
      )}
      {media.length > 1 && (
        <>
          <button className="nav prev" aria-label="Previous image" onClick={() => onIndex((index - 1 + media.length) % media.length)}>‹</button>
          <button className="nav next" aria-label="Next image" onClick={() => onIndex((index + 1) % media.length)}>›</button>
          <div className="counter">{index + 1}/{media.length}</div>
        </>
      )}
    </div>
  );
}

export function useBusy() {
  const [busy, setBusy] = useState<string | null>(null);
  const run = async (key: string, action: () => Promise<void>, onError: (message: string) => void) => {
    setBusy(key);
    try {
      await action();
    } catch (error) {
      onError((error as Error).message);
    } finally {
      setBusy(null);
    }
  };
  return [busy, run] as const;
}

export function copy(text: string) {
  return navigator.clipboard.writeText(text);
}

/** Seconds since the component appeared. */
function useElapsed() {
  const [start] = useState(Date.now());
  const [, tick] = useState(0);
  useEffect(() => {
    const intervalId = setInterval(() => tick((count) => count + 1), 250);
    return () => clearInterval(intervalId);
  }, []);
  return (Date.now() - start) / 1000;
}

/**
 * Shows what a slow call is doing. Steps are [label, usual seconds]; the last step stays until the call ends.
 * The server answers once at the end, so earlier steps move on by their usual time.
 */
export function Working({ steps, hint }: { steps: [string, number][]; hint?: string }) {
  const elapsedSeconds = useElapsed();
  let cumulativeSeconds = 0;
  let current = steps.length - 1;
  for (let i = 0; i < steps.length; i++) {
    cumulativeSeconds += steps[i]![1];
    if (elapsedSeconds < cumulativeSeconds) {
      current = i;
      break;
    }
  }
  return (
    <div className="working">
      <ol>
        {steps.map(([label], index) => (
          <li key={label} className={index < current ? "done" : index === current ? "now" : ""}>
            {index < current ? "✓" : index === current ? <span className="spinner" /> : "○"} {label}
          </li>
        ))}
      </ol>
      <div className="small muted">{elapsedSeconds.toFixed(0)} s{hint ? " · " + hint : ""}</div>
    </div>
  );
}

/** An image straight from Instagram's servers (we keep only links). Old links expire. */
export function IgImage({ item, className, title, onClick }: { item: MediaItem | undefined; className?: string; title?: string; onClick?: () => void }) {
  const [broken, setBroken] = useState(false);
  const url = imageUrlOf(item);
  useEffect(() => setBroken(false), [url]);
  if (!url || broken) {
    return <div className={(className ?? "") + " expired"} title={title} onClick={onClick}>Link expired</div>;
  }
  return <img className={className} src={url} title={title} alt={title ?? "Instagram image"} onClick={onClick} referrerPolicy="no-referrer" onError={() => setBroken(true)} />;
}

/** A dialog: Escape and a click outside call onClose; focus moves into it when it opens. */
export function Modal({ title, onClose, children, wide }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  const box = useRef<HTMLDivElement>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose; // the latest handler, without re-running the effect (that would steal focus)
  useEffect(() => {
    const previousFocus = document.activeElement as HTMLElement | null;
    box.current?.querySelector<HTMLElement>("textarea:not(:disabled), input:not(:disabled), button:not(.close)")?.focus();
    // Only the dialog on top reacts (a dialog can open another one, e.g. the compare view).
    const isTopModal = () => { const modals = document.querySelectorAll(".modal"); return modals[modals.length - 1] === box.current; };
    const handleKeyDown = (event: KeyboardEvent) => event.key === "Escape" && isTopModal() && closeRef.current();
    addEventListener("keydown", handleKeyDown);
    return () => {
      removeEventListener("keydown", handleKeyDown);
      previousFocus?.focus();
    };
  }, []);
  return (
    <div className="modal-bg" onClick={() => closeRef.current()}>
      <div ref={box} className={"modal" + (wide ? " wide" : "")} role="dialog" aria-modal="true" aria-label={title} onClick={(event) => event.stopPropagation()}>
        {children}
      </div>
    </div>
  );
}

/** A button that looks like a link (keyboard and screen readers treat it as a button). */
/**
 * A settings-style panel whose title folds it open or closed. The choice is kept per panel in this browser (localStorage).
 * extra: things on the right of the title (badges, buttons), shown only while open unless keepExtra.
 */
export function Panel({ id, title, extra, keepExtra, children }: { id: string; title: string; extra?: ReactNode; keepExtra?: boolean; children: ReactNode }) {
  const key = "panel." + id;
  const [open, setOpen] = useState(() => localStorage.getItem(key) !== "closed");
  const toggle = () => {
    localStorage.setItem(key, open ? "closed" : "open");
    setOpen(!open);
  };
  return (
    <div className={"panel fold-panel" + (open ? "" : " closed")}>
      <div className="row panel-head">
        <button type="button" className="panel-toggle" aria-expanded={open} title={open ? "Collapse" : "Expand"} onClick={toggle}>
          <h2>{title}</h2>
        </button>
        {extra && (open || keepExtra) && <><span className="grow" />{extra}</>}
      </div>
      <div className="panel-body" hidden={!open}>{children}</div>
    </div>
  );
}

export function LinkButton({ onClick, children }: { onClick: () => void; children: ReactNode }) {
  return <button type="button" className="link" onClick={onClick}>{children}</button>;
}
