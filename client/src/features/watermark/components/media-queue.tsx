import classes from "@/features/watermark/styles/classes";
import { joinClasses } from "@/shared/styles/join-classes";
import { type TranslationKey, I18N_KEYS, tr } from "@/shared/i18n";
import type { State, PreviewMedia } from "@/shared/types";
import {
  Badge,
  Button,
  MediaThumbnail,
  Modal,
  ModalHeader,
  NotificationBadge,
  Surface,
  type BadgeTone,
  Spinner,
} from "@/shared/components";
import { WatermarkItemStatus } from "@/features/watermark/types";
import { useId, useState, type JSX } from "react";
import type { WatermarkItemView } from "@/features/watermark/types";

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function formatDur(sec: number): string {
  const totalSeconds: number = Math.round(sec);
  return `${Math.floor(totalSeconds / 60)}:${String(totalSeconds % 60).padStart(2, "0")}`;
}

const ITEM_BADGE: Record<WatermarkItemView["status"], { label: TranslationKey; cls: BadgeTone }> = {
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
}: Props): JSX.Element {
  const titleId: string = useId();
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
    <Surface as="section" className={classes.wmQueuePanel} aria-labelledby={titleId}>
      <div className={classes.row} style={{ marginBottom: 10 }}>
        <h2 id={titleId} style={{ margin: 0 }}>
          {tr(I18N_KEYS.NUMBER_2_MEDIA_LIST)}
        </h2>
        <NotificationBadge inactive={items.length === 0}>{items.length}</NotificationBadge>
        <span className={classes.grow} />
        {items.length > 1 && (
          <span className={joinClasses(classes.small, classes.muted)}>{tr(I18N_KEYS.DRAG_TO_SORT)}</span>
        )}
      </div>

      {!items.length ? (
        <p className={joinClasses(classes.small, classes.muted)} style={{ margin: 0 }}>
          {tr(I18N_KEYS.NO)} {videoOnly ? tr(I18N_KEYS.VIDEOS_LOWERCASE) : tr(I18N_KEYS.VIDEOS_OR_IMAGES)}{" "}
          {tr(I18N_KEYS.YET_UPLOAD_FILES_ADD)}
        </p>
      ) : (
        <div className={classes.wmQueue} role="list">
          {items.map((item, idx) => {
            const badge: { label: TranslationKey; cls: BadgeTone } =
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
                className={joinClasses(
                  classes.wmQItem,
                  isSelected ? classes.active : "",
                  overId === item.id ? classes.dragOver : "",
                  dragId === item.id ? classes.dragging : "",
                )}
              >
                <span
                  className={joinClasses(classes.wmQHandle, !draggable ? classes.disabled : "")}
                  title={isRunning ? tr(I18N_KEYS.CANNOT_REORDER_WHILE_RUNNING) : tr(I18N_KEYS.DRAG_TO_REORDER)}
                  aria-hidden="true"
                >
                  ⋮⋮
                </span>

                <MediaThumbnail className={classes.wmQThumb} items={media} index={idx}>
                  {item.hasThumb ? (
                    <img src={`${endpoint}/items/${encodeURIComponent(item.id)}/thumb`} alt="" loading="lazy" />
                  ) : (
                    <span className={joinClasses(classes.small, classes.muted)}>
                      {item.media.kind === "video" ? tr(I18N_KEYS.VID) : tr(I18N_KEYS.IMG)}
                    </span>
                  )}
                  <span className={classes.wmQKind}>
                    {item.media.kind === "video" ? tr(I18N_KEYS.VID) : tr(I18N_KEYS.IMG)}
                  </span>
                </MediaThumbnail>

                <div className={joinClasses(classes.wmQInfo, classes.grow)}>
                  <div className={classes.row} style={{ gap: 6, flexWrap: "nowrap" }}>
                    <span className={joinClasses(classes.small, classes.muted)}>{idx + 1}.</span>
                    <b className={classes.wmQName} title={item.media.name}>
                      {item.media.name}
                    </b>
                  </div>
                  <div className={joinClasses(classes.row, classes.small, classes.muted)} style={{ gap: 8 }}>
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

                <Badge tone={isRunning && item.pendingScriptMatch ? "published" : badge.cls} status>
                  {isRunning && !item.pendingScriptMatch && <Spinner />}
                  {isRunning && item.cancel
                    ? tr(I18N_KEYS.STOPPING_ELLIPSIS)
                    : isRunning && item.pendingScriptMatch
                      ? tr(I18N_KEYS.SCRIPT_MATCH)
                      : tr(badge.label)}
                </Badge>

                {(isRunning || item.status === WatermarkItemStatus.QUEUED) && (
                  <Button
                    type="button"
                    variant="danger"
                    className={classes.wmQAction}
                    aria-label={tr(I18N_KEYS.STOP_VALUE1, { value1: item.media.name })}
                    disabled={item.cancel}
                    onClick={(event) => {
                      event.stopPropagation();
                      onStop(item.id);
                    }}
                  >
                    {tr(I18N_KEYS.STOP)}
                  </Button>
                )}

                {item.status === WatermarkItemStatus.CANCELLED && (
                  <Button
                    type="button"
                    className={classes.wmQAction}
                    aria-label={tr(I18N_KEYS.RETRY_VALUE1, { value1: item.media.name })}
                    disabled={!canRetry}
                    onClick={(event) => {
                      event.stopPropagation();
                      onRetry(item.id);
                    }}
                  >
                    {tr(I18N_KEYS.RETRY)}
                  </Button>
                )}

                <Button
                  type="button"
                  variant="close"
                  className={classes.wmQRemove}
                  aria-label={tr(I18N_KEYS.REMOVE_VALUE1, { value1: item.media.name })}
                  title={isRunning ? tr(I18N_KEYS.STOP_PROCESSING_BEFORE_REMOVING) : tr(I18N_KEYS.REMOVE_FROM_LIST)}
                  disabled={isRunning}
                  onClick={(event) => {
                    event.stopPropagation();
                    setConfirmItem(item);
                  }}
                >
                  ✕
                </Button>
              </div>
            );
          })}
        </div>
      )}

      {confirmItem && (
        <Modal
          title={tr(I18N_KEYS.REMOVE_ITEM)}
          onClose={() => setConfirmItem(null)}
          dismissible={!removing}
          style={{ width: "min(440px, 92vw)" }}
        >
          <ModalHeader
            heading={tr(I18N_KEYS.REMOVE_ITEM)}
            onClose={() => setConfirmItem(null)}
            closeDisabled={removing}
          />
          <p style={{ margin: "0 0 14px" }}>
            {tr(I18N_KEYS.REMOVE)} <b>{confirmItem.media.name}</b> {tr(I18N_KEYS.FROM_THE_MEDIA_LIST)}
            {confirmItem.result ? " " + tr(I18N_KEYS.GENERATED_CLEAN_OUTPUT_ALSO) : ""}
          </p>
          <footer className={classes.row} style={{ justifyContent: "flex-end" }}>
            <Button disabled={removing} onClick={() => setConfirmItem(null)}>
              {tr(I18N_KEYS.CANCEL)}
            </Button>
            <Button variant="danger" disabled={removing} onClick={() => void confirmDelete()}>
              {removing ? "Removing…" : tr(I18N_KEYS.REMOVE)}
            </Button>
          </footer>
        </Modal>
      )}
    </Surface>
  );
}
