import { MediaThumbnail, type PreviewMedia } from "@/shared/components/media-popup";
import { WatermarkItemStatus } from "./types";
import { useId, useState } from "react";
import type { WatermarkItemView } from "./types";

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function formatDur(sec: number): string {
  const totalSeconds = Math.round(sec);
  return `${Math.floor(totalSeconds / 60)}:${String(totalSeconds % 60).padStart(2, "0")}`;
}

const ITEM_BADGE: Record<WatermarkItemView["status"], { label: string; cls: string }> = {
  [WatermarkItemStatus.READY]: { label: "Ready", cls: "light" },
  [WatermarkItemStatus.QUEUED]: { label: "Queued", cls: "draft" },
  [WatermarkItemStatus.RUNNING]: { label: "In progress", cls: "scheduled" },
  [WatermarkItemStatus.COMPLETED]: { label: "Done", cls: "published" },
  [WatermarkItemStatus.FAILED]: { label: "Failed", cls: "failed" },
  [WatermarkItemStatus.CANCELLED]: { label: "Stopped", cls: "draft" },
};

interface Props {
  endpoint: string;
  videoOnly?: boolean;
  items: WatermarkItemView[];
  selectedId: string | null;
  onSelect: (id: string) => void;
  onStop: (id: string) => void;
  canRetry: boolean;
  onRetry: (id: string) => void;
  onRemove: (id: string) => Promise<void>;
  onReorder: (ids: string[]) => Promise<void>;
}

/** Separate left-column section listing all uploaded & URL videos/images with thumbnails, status, drag-to-sort, and confirmed remove. */
export function MediaQueue({ endpoint, videoOnly, items, selectedId, onSelect, onStop, canRetry, onRetry, onRemove, onReorder }: Props) {
  const titleId = useId();
  const confirmTitleId = useId();
  const [dragId, setDragId] = useState<string | null>(null);
  const [overId, setOverId] = useState<string | null>(null);
  const [confirmItem, setConfirmItem] = useState<WatermarkItemView | null>(null);
  const [removing, setRemoving] = useState(false);
  const media: PreviewMedia[] = items.map((item) => {
    const id = encodeURIComponent(item.id);
    return {
      type: item.media.kind === "video" ? "VIDEO" : "IMAGE",
      url: `${endpoint}/media/${id}/before`,
      thumbnailUrl: item.hasThumb ? `${endpoint}/items/${id}/thumb` : null,
      label: item.media.name,
    };
  });

  const handleDrop = (targetId: string) => {
    if (!dragId || dragId === targetId) {
      setDragId(null);
      setOverId(null);
      return;
    }
    const ids = items.map((item) => item.id);
    const from = ids.indexOf(dragId);
    const to = ids.indexOf(targetId);
    if (from < 0 || to < 0) {
      setDragId(null);
      setOverId(null);
      return;
    }
    ids.splice(from, 1);
    ids.splice(to, 0, dragId);
    setDragId(null);
    setOverId(null);
    void onReorder(ids);
  };

  const confirmDelete = async () => {
    if (!confirmItem || removing) return;
    setRemoving(true);
    try {
      await onRemove(confirmItem.id);
      setConfirmItem(null);
    } finally {
      setRemoving(false);
    }
  };

  return (
    <section className="panel wm-queue-panel" aria-labelledby={titleId}>
      <div className="row" style={{ marginBottom: 10 }}>
        <h2 id={titleId} style={{ margin: 0 }}>2. Media list</h2>
        <span className="badge">{items.length}</span>
        <span className="grow" />
        {items.length > 1 && <span className="small muted">Drag to sort</span>}
      </div>

      {!items.length ? (
        <p className="small muted" style={{ margin: 0 }}>
          No {videoOnly ? "videos" : "videos or images"} yet. Upload files or add URLs above.
        </p>
      ) : (
        <div className="wm-queue" role="list">
          {items.map((item, idx) => {
            const badge = ITEM_BADGE[item.status] ?? ITEM_BADGE[WatermarkItemStatus.READY];
            const isSelected = item.id === selectedId;
            const isRunning = item.status === WatermarkItemStatus.RUNNING;
            const draggable = items.length > 1 && !isRunning;
            return (
              <div
                key={item.id}
                role="listitem"
                draggable={draggable}
                onDragStart={(event) => {
                  if (!draggable) return;
                  setDragId(item.id);
                  event.dataTransfer.effectAllowed = "move";
                  event.dataTransfer.setData("text/plain", item.id);
                }}
                onDragOver={(event) => {
                  if (!dragId || dragId === item.id) return;
                  event.preventDefault();
                  event.dataTransfer.dropEffect = "move";
                  setOverId(item.id);
                }}
                onDragLeave={() => { if (overId === item.id) setOverId(null); }}
                onDrop={(event) => {
                  event.preventDefault();
                  handleDrop(item.id);
                }}
                onDragEnd={() => { setDragId(null); setOverId(null); }}
                onClick={() => onSelect(item.id)}
                className={
                  "wm-q-item"
                  + (isSelected ? " active" : "")
                  + (overId === item.id ? " drag-over" : "")
                  + (dragId === item.id ? " dragging" : "")
                }
              >
                <span
                  className={"wm-q-handle" + (!draggable ? " disabled" : "")}
                  title={isRunning ? "Cannot reorder while running" : "Drag to reorder"}
                  aria-hidden="true"
                >
                  ⋮⋮
                </span>

                <MediaThumbnail className="wm-q-thumb" items={media} index={idx}>
                  {item.hasThumb ? (
                    <img src={`${endpoint}/items/${encodeURIComponent(item.id)}/thumb`} alt="" loading="lazy" />
                  ) : (
                    <span className="small muted">{item.media.kind === "video" ? "VID" : "IMG"}</span>
                  )}
                  <span className="wm-q-kind">{item.media.kind === "video" ? "VID" : "IMG"}</span>
                </MediaThumbnail>

                <div className="wm-q-info grow">
                  <div className="row" style={{ gap: 6, flexWrap: "nowrap" }}>
                    <span className="small muted">{idx + 1}.</span>
                    <b className="wm-q-name" title={item.media.name}>{item.media.name}</b>
                  </div>
                  <div className="row small muted" style={{ gap: 8 }}>
                    {item.media.width && item.media.height && <span>{item.media.width}×{item.media.height}</span>}
                    {item.media.durationSec !== null && <span>{formatDur(item.media.durationSec)}</span>}
                    <span>{formatBytes(item.media.bytes)}</span>
                    {item.media.sourceUrl && (
                      <a
                        href={item.media.sourceUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        onClick={(event) => event.stopPropagation()}
                      >
                        URL ↗
                      </a>
                    )}
                  </div>
                </div>

                <span className={"badge status-label " + (isRunning && item.pendingScriptMatch ? "published" : badge.cls)}>
                  {isRunning && !item.pendingScriptMatch && <span className="spinner" />}
                  {isRunning && item.cancel
                    ? "Stopping…"
                    : isRunning && item.pendingScriptMatch
                      ? "Script match"
                      : badge.label}
                </span>

                {(isRunning || item.status === WatermarkItemStatus.QUEUED) && (
                  <button
                    type="button"
                    className="danger wm-q-action"
                    aria-label={`Stop ${item.media.name}`}
                    disabled={item.cancel}
                    onClick={(event) => {
                      event.stopPropagation();
                      onStop(item.id);
                    }}
                  >
                    Stop
                  </button>
                )}

                {item.status === WatermarkItemStatus.CANCELLED && (
                  <button
                    type="button"
                    className="wm-q-action"
                    aria-label={`Retry ${item.media.name}`}
                    disabled={!canRetry}
                    onClick={(event) => {
                      event.stopPropagation();
                      onRetry(item.id);
                    }}
                  >
                    Retry
                  </button>
                )}

                <button
                  type="button"
                  className="close wm-q-remove"
                  aria-label={`Remove ${item.media.name}`}
                  title={isRunning ? "Stop processing before removing" : "Remove from list"}
                  disabled={isRunning}
                  onClick={(event) => {
                    event.stopPropagation();
                    setConfirmItem(item);
                  }}
                >
                  ✕
                </button>
              </div>
            );
          })}
        </div>
      )}

      {confirmItem && (
        <div
          className="modal-bg"
          role="dialog"
          aria-modal="true"
          aria-labelledby={confirmTitleId}
          onClick={(event) => { if (event.target === event.currentTarget && !removing) setConfirmItem(null); }}
        >
          <div className="modal" style={{ width: "min(440px, 92vw)" }}>
            <header className="bar">
              <h2 id={confirmTitleId}>Remove item?</h2>
              <span className="grow" />
              <button type="button" className="close" aria-label="Close" disabled={removing} onClick={() => setConfirmItem(null)}>✕</button>
            </header>
            <p style={{ margin: "0 0 14px" }}>
              Remove <b>{confirmItem.media.name}</b> from the media list?
              {confirmItem.result ? " Its generated clean output will also be removed." : ""}
            </p>
            <footer className="row" style={{ justifyContent: "flex-end" }}>
              <button type="button" disabled={removing} onClick={() => setConfirmItem(null)}>Cancel</button>
              <button type="button" className="danger" disabled={removing} onClick={() => void confirmDelete()}>
                {removing ? "Removing…" : "Remove"}
              </button>
            </footer>
          </div>
        </div>
      )}
    </section>
  );
}
