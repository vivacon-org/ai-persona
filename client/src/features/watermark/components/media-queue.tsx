import { type TranslationKey, I18N_KEYS, tr } from "@/shared/i18n";
import type { State, PreviewMedia } from "@/shared/types";
import { MediaThumbnail } from "@/shared/components";
import { WatermarkItemStatus } from "../types";
import { useId, useState } from "react";
import type { WatermarkItemView } from "../types";

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function formatDur(sec: number): string {
  const totalSeconds: number = Math.round(sec);
  return `${Math.floor(totalSeconds / 60)}:${String(totalSeconds % 60).padStart(2, "0")}`;
}

const ITEM_BADGE: Record<WatermarkItemView["status"], { label: TranslationKey; cls: string }> = {
  [WatermarkItemStatus.READY]: { label: I18N_KEYS.READY, cls: "light" },
  [WatermarkItemStatus.QUEUED]: { label: I18N_KEYS.QUEUED, cls: "draft" },
  [WatermarkItemStatus.RUNNING]: { label: I18N_KEYS.IN_PROGRESS, cls: "scheduled" },
  [WatermarkItemStatus.COMPLETED]: { label: I18N_KEYS.DONE, cls: "published" },
  [WatermarkItemStatus.FAILED]: { label: I18N_KEYS.FAILED, cls: "failed" },
  [WatermarkItemStatus.CANCELLED]: { label: I18N_KEYS.STOPPED, cls: "draft" },
};

type Props = {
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
};

/** Separate left-column section listing all uploaded & URL videos/images with thumbnails, status, drag-to-sort, and confirmed remove. */
export function MediaQueue({
  endpoint,
  videoOnly,
  items,
  selectedId,
  onSelect,
  onStop,
  canRetry,
  onRetry,
  onRemove,
  onReorder,
}: Props) {
  const titleId: string = useId();
  const confirmTitleId: string = useId();
  const [dragId, setDragId]: State<string | null> = useState<string | null>(null);
  const [overId, setOverId]: State<string | null> = useState<string | null>(null);
  const [confirmItem, setConfirmItem]: State<WatermarkItemView | null> = useState<WatermarkItemView | null>(null);
  const [removing, setRemoving]: State<boolean> = useState(false);
  const media: PreviewMedia[] = items.map((item) => {
    const id: string = encodeURIComponent(item.id);
    return {
      type: item.media.kind === "video" ? "VIDEO" : "IMAGE",
      url: `${endpoint}/media/${id}/before`,
      thumbnailUrl: item.hasThumb ? `${endpoint}/items/${id}/thumb` : null,
      label: item.media.name,
    };
  });

  const handleDrop: (targetId: string) => void = (targetId: string) => {
    if (!dragId || dragId === targetId) {
      setDragId(null);
      setOverId(null);
      return;
    }
    const ids: string[] = items.map((item) => item.id);
    const from: number = ids.indexOf(dragId);
    const to: number = ids.indexOf(targetId);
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

  const confirmDelete: () => Promise<void> = async () => {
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
        <h2 id={titleId} style={{ margin: 0 }}>
          {tr(I18N_KEYS.NUMBER_2_MEDIA_LIST)}
        </h2>
        <span className="badge">{items.length}</span>
        <span className="grow" />
        {items.length > 1 && <span className="small muted">{tr(I18N_KEYS.DRAG_TO_SORT)}</span>}
      </div>

      {!items.length ? (
        <p className="small muted" style={{ margin: 0 }}>
          {tr(I18N_KEYS.NO)} {videoOnly ? tr(I18N_KEYS.VIDEOS_LOWERCASE) : tr(I18N_KEYS.VIDEOS_OR_IMAGES)}{" "}
          {tr(I18N_KEYS.YET_UPLOAD_FILES_ADD)}
        </p>
      ) : (
        <div className="wm-queue" role="list">
          {items.map((item, idx) => {
            const badge: { label: TranslationKey; cls: string } =
              ITEM_BADGE[item.status] ?? ITEM_BADGE[WatermarkItemStatus.READY];
            const isSelected: boolean = item.id === selectedId;
            const isRunning: boolean = item.status === WatermarkItemStatus.RUNNING;
            const draggable: boolean = items.length > 1 && !isRunning;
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
                onDragLeave={() => {
                  if (overId === item.id) setOverId(null);
                }}
                onDrop={(event) => {
                  event.preventDefault();
                  handleDrop(item.id);
                }}
                onDragEnd={() => {
                  setDragId(null);
                  setOverId(null);
                }}
                onClick={() => onSelect(item.id)}
                className={
                  "wm-q-item" +
                  (isSelected ? " " + "active" : "") +
                  (overId === item.id ? " drag-over" : "") +
                  (dragId === item.id ? " dragging" : "")
                }
              >
                <span
                  className={"wm-q-handle" + (!draggable ? " disabled" : "")}
                  title={isRunning ? tr(I18N_KEYS.CANNOT_REORDER_WHILE_RUNNING) : tr(I18N_KEYS.DRAG_TO_REORDER)}
                  aria-hidden="true"
                >
                  ⋮⋮
                </span>

                <MediaThumbnail className="wm-q-thumb" items={media} index={idx}>
                  {item.hasThumb ? (
                    <img src={`${endpoint}/items/${encodeURIComponent(item.id)}/thumb`} alt="" loading="lazy" />
                  ) : (
                    <span className="small muted">
                      {item.media.kind === "video" ? tr(I18N_KEYS.VID) : tr(I18N_KEYS.IMG)}
                    </span>
                  )}
                  <span className="wm-q-kind">
                    {item.media.kind === "video" ? tr(I18N_KEYS.VID) : tr(I18N_KEYS.IMG)}
                  </span>
                </MediaThumbnail>

                <div className="wm-q-info grow">
                  <div className="row" style={{ gap: 6, flexWrap: "nowrap" }}>
                    <span className="small muted">{idx + 1}.</span>
                    <b className="wm-q-name" title={item.media.name}>
                      {item.media.name}
                    </b>
                  </div>
                  <div className="row small muted" style={{ gap: 8 }}>
                    {item.media.width && item.media.height && (
                      <span>
                        {item.media.width}×{item.media.height}
                      </span>
                    )}
                    {item.media.durationSec !== null && <span>{formatDur(item.media.durationSec)}</span>}
                    <span>{formatBytes(item.media.bytes)}</span>
                    {item.media.sourceUrl && (
                      <a
                        href={item.media.sourceUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        onClick={(event) => event.stopPropagation()}
                      >
                        {tr(I18N_KEYS.URL)}
                      </a>
                    )}
                  </div>
                </div>

                <span
                  className={"badge status-label " + (isRunning && item.pendingScriptMatch ? "published" : badge.cls)}
                >
                  {isRunning && !item.pendingScriptMatch && <span className="spinner" />}
                  {isRunning && item.cancel
                    ? tr(I18N_KEYS.STOPPING_ELLIPSIS)
                    : isRunning && item.pendingScriptMatch
                      ? tr(I18N_KEYS.SCRIPT_MATCH)
                      : tr(badge.label)}
                </span>

                {(isRunning || item.status === WatermarkItemStatus.QUEUED) && (
                  <button
                    type="button"
                    className="danger wm-q-action"
                    aria-label={tr(I18N_KEYS.STOP_VALUE1, { value1: item.media.name })}
                    disabled={item.cancel}
                    onClick={(event) => {
                      event.stopPropagation();
                      onStop(item.id);
                    }}
                  >
                    {tr(I18N_KEYS.STOP)}
                  </button>
                )}

                {item.status === WatermarkItemStatus.CANCELLED && (
                  <button
                    type="button"
                    className="wm-q-action"
                    aria-label={tr(I18N_KEYS.RETRY_VALUE1, { value1: item.media.name })}
                    disabled={!canRetry}
                    onClick={(event) => {
                      event.stopPropagation();
                      onRetry(item.id);
                    }}
                  >
                    {tr(I18N_KEYS.RETRY)}
                  </button>
                )}

                <button
                  type="button"
                  className="close wm-q-remove"
                  aria-label={tr(I18N_KEYS.REMOVE_VALUE1, { value1: item.media.name })}
                  title={isRunning ? tr(I18N_KEYS.STOP_PROCESSING_BEFORE_REMOVING) : tr(I18N_KEYS.REMOVE_FROM_LIST)}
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
          onClick={(event) => {
            if (event.target === event.currentTarget && !removing) setConfirmItem(null);
          }}
        >
          <div className="modal" style={{ width: "min(440px, 92vw)" }}>
            <header className="bar">
              <h2 id={confirmTitleId}>{tr(I18N_KEYS.REMOVE_ITEM)}</h2>
              <span className="grow" />
              <button
                type="button"
                className="close"
                aria-label={tr(I18N_KEYS.CLOSE)}
                disabled={removing}
                onClick={() => setConfirmItem(null)}
              >
                ✕
              </button>
            </header>
            <p style={{ margin: "0 0 14px" }}>
              {tr(I18N_KEYS.REMOVE)} <b>{confirmItem.media.name}</b> {tr(I18N_KEYS.FROM_THE_MEDIA_LIST)}
              {confirmItem.result ? " " + tr(I18N_KEYS.GENERATED_CLEAN_OUTPUT_ALSO) : ""}
            </p>
            <footer className="row" style={{ justifyContent: "flex-end" }}>
              <button type="button" disabled={removing} onClick={() => setConfirmItem(null)}>
                {tr(I18N_KEYS.CANCEL)}
              </button>
              <button type="button" className="danger" disabled={removing} onClick={() => void confirmDelete()}>
                {removing ? "Removing…" : tr(I18N_KEYS.REMOVE)}
              </button>
            </footer>
          </div>
        </div>
      )}
    </section>
  );
}
