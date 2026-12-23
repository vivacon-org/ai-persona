import classes from "@/features/publishing/styles/classes";
import { joinClasses } from "@/shared/styles/join-classes";
import { I18N_KEYS, tr } from "@/shared/i18n";
import type { Notify, State, PreviewMedia } from "@/shared/types";
import {
  InfiniteList,
  FileDropZone,
  FilterGroup,
  MediaThumbnail,
  Modal,
  ModalHeader,
  NotificationBadge,
  Button,
} from "@/shared/components";
import { api } from "@/shared/api";
import { errorMessage, prepareUpload, resultPreview } from "@/shared/utils";
import { useEffect, useMemo, useState, type JSX } from "react";
import type { FlowResult } from "@/features/studio";

type PickerMode = "studio" | "upload";

type LocalItem = {
  key: string;
  file: File;
  previewUrl: string;
  isVideo: boolean;
};

/** Picks reviewed Studio media or uploads local images/videos directly for a new post or carousel. */
export function NewPostPicker({
  ready,
  notify,
  onClose,
  onCreate,
}: {
  ready: FlowResult[];
  notify: Notify;
  onClose: () => void;
  onCreate: (ids: string[]) => void;
}): JSX.Element {
  const [mode, setMode]: State<PickerMode> = useState<PickerMode>(ready.length > 0 ? "studio" : "upload");
  const [chosen, setChosen]: State<string[]> = useState<string[]>([]);
  const [localItems, setLocalItems]: State<LocalItem[]> = useState<LocalItem[]>([]);
  const [uploading, setUploading]: State<boolean> = useState(false);

  const media: PreviewMedia[] = useMemo(
    () =>
      ready.map((r, index) =>
        resultPreview(r.file, tr(I18N_KEYS.APPROVED_FLOW_RESULT_LOWERCASE, { value1: index + 1 })),
      ),
    [ready],
  );

  // Clean up object URLs on unmount.
  useEffect(() => {
    return () => {
      for (const item of localItems) URL.revokeObjectURL(item.previewUrl);
    };
  }, []);

  const addFiles: (files: FileList | File[]) => void = (files: FileList | File[]) => {
    const incoming: File[] = Array.from(files);
    if (!incoming.length) return;
    setLocalItems((current) => {
      const remaining: number = Math.max(0, 10 - current.length);
      if (!remaining) {
        notify("Up to 10 images or videos per post.", "error");
        return current;
      }
      const next: LocalItem[] = incoming.slice(0, remaining).map((file, idx) => ({
        key: `${Date.now()}-${idx}-${file.name}`,
        file,
        previewUrl: URL.createObjectURL(file),
        isVideo: file.type.startsWith("video/") || /\.(mp4|mov)$/i.test(file.name),
      }));
      return [...current, ...next];
    });
  };

  const removeLocal: (key: string) => void = (key: string) => {
    setLocalItems((current) => {
      const removed: LocalItem | undefined = current.find((item) => item.key === key);
      if (removed) URL.revokeObjectURL(removed.previewUrl);
      return current.filter((item) => item.key !== key);
    });
  };

  const createFromUpload: () => Promise<void> = async () => {
    if (!localItems.length || uploading) return;
    setUploading(true);
    try {
      const uploadedIds: string[] = [];
      for (const item of localItems) {
        const prepared: { file: File; width: number; height: number } = await prepareUpload(item.file);
        const saved: FlowResult = await api<FlowResult>(
          `/api/results/upload?w=${prepared.width}&h=${prepared.height}`,
          {
            method: "POST",
            body: prepared.file,
            headers: { "Content-Type": prepared.file.type || "image/jpeg" },
          },
        );
        uploadedIds.push(saved.id);
      }
      onCreate(uploadedIds);
    } catch (error) {
      notify(errorMessage(error), "error");
    } finally {
      setUploading(false);
    }
  };

  const count: number = mode === "studio" ? chosen.length : localItems.length;
  const localPreviews: PreviewMedia[] = localItems.map((item) => ({
    type: item.isVideo ? "VIDEO" : "IMAGE",
    url: item.previewUrl,
    thumbnailUrl: item.previewUrl,
    label: item.file.name,
  }));

  return (
    <Modal title={tr(I18N_KEYS.NEW_POST)} onClose={uploading ? () => {} : onClose}>
      <ModalHeader heading={tr(I18N_KEYS.NEW_POST)} onClose={onClose}>
        <span className={joinClasses(classes.small, classes.muted)}>{tr(I18N_KEYS.CHOOSE_10_PHOTOS_VIDEOS)}</span>
      </ModalHeader>
      <div className={classes.row}>
        <FilterGroup<PickerMode>
          label="Source"
          options={[
            { value: "studio", label: tr(I18N_KEYS.STUDIO), count: ready.length },
            { value: "upload", label: "Upload", count: localItems.length },
          ]}
          value={mode}
          onChange={setMode}
        />
      </div>
      {mode === "studio" ? (
        ready.length === 0 ? (
          <div className={classes.modalScroll}>
            <p className={classes.muted}>No unused Studio media yet. Upload images or videos directly instead.</p>
            <Button type="button" variant="primary" onClick={() => setMode("upload")}>
              Upload directly
            </Button>
          </div>
        ) : (
          <div className={classes.modalScroll}>
            <InfiniteList items={ready} className={classes.pickgrid}>
              {(r, index) => {
                const n: number = chosen.indexOf(r.id);
                return (
                  <div key={r.id} className={joinClasses(classes.pick, classes.col, n >= 0 ? classes.selected : "")}>
                    <MediaThumbnail items={media} index={index} />
                    {n >= 0 && <NotificationBadge className={classes.order}>{n + 1}</NotificationBadge>}
                    <Button
                      type="button"
                      aria-pressed={n >= 0}
                      aria-label={tr(I18N_KEYS.SELECT_FLOW_RESULT_POST, { value1: index + 1 })}
                      disabled={n < 0 && chosen.length >= 10}
                      onClick={() =>
                        setChosen((current) =>
                          current.includes(r.id)
                            ? current.filter((id) => id !== r.id)
                            : [...current, r.id].slice(0, 10),
                        )
                      }
                    >
                      {n >= 0 ? tr(I18N_KEYS.REMOVE) : tr(I18N_KEYS.ADD_TO_POST)}
                    </Button>
                  </div>
                );
              }}
            </InfiniteList>
          </div>
        )
      ) : (
        <div className={classes.modalScroll}>
          <FileDropZone
            accept="image/png,image/jpeg,image/webp,video/mp4,video/quicktime,.mov"
            multiple
            disabled={uploading || localItems.length >= 10}
            onFiles={addFiles}
          >
            {localItems.length >= 10
              ? "Maximum 10 items reached."
              : "Drop images or videos here, or click to choose (PNG, JPG, WEBP, MP4, MOV — up to 10 for a carousel)."}
          </FileDropZone>
          {localItems.length > 0 && (
            <div className={classes.pickgrid}>
              {localItems.map((item, index) => (
                <div key={item.key} className={joinClasses(classes.pick, classes.col, classes.selected)}>
                  <MediaThumbnail items={localPreviews} index={index} />
                  <NotificationBadge className={classes.order}>{index + 1}</NotificationBadge>
                  <Button type="button" disabled={uploading} onClick={() => removeLocal(item.key)}>
                    {tr(I18N_KEYS.REMOVE)}
                  </Button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
      <footer className={classes.bar}>
        <div className={classes.grow} />
        <Button
          variant="primary"
          disabled={!count || uploading}
          onClick={() => (mode === "studio" ? onCreate(chosen) : void createFromUpload())}
        >
          {uploading
            ? "Uploading…"
            : count > 1
              ? tr(I18N_KEYS.CREATE_CAROUSEL_ITEMS, { value1: count })
              : tr(I18N_KEYS.CREATE_POST)}
        </Button>
      </footer>
    </Modal>
  );
}
