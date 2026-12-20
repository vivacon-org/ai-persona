import classes from "@/features/watermark/styles/classes";
import { joinClasses } from "@/shared/styles/join-classes";
import { I18N_KEYS, tr } from "@/shared/i18n";
import type { ReactNode } from "react";
import { FileDropZone, ProgressBar } from "@/shared/components";

const VIDEO_ACCEPT: ".mp4,.mov,.mkv,.avi,.m4v,.webm,video/*" = ".mp4,.mov,.mkv,.avi,.m4v,.webm,video/*";

type Props = {
  videoOnly?: boolean;
  disabled: boolean;
  uploadLabel: string | null;
  uploadPct: number | null;
  onUploadFiles: (files: File[]) => void;
};

/** Drag-and-drop / browse multiple local files to queue for watermark removal. */
export function MediaInput({ videoOnly, disabled, uploadLabel, uploadPct, onUploadFiles }: Props) {
  const progressLabel: string = uploadLabel ?? tr(I18N_KEYS.UPLOADING_MEDIA);
  const progress: ReactNode = uploadPct !== null && (
    <div className={classes.col} style={{ gap: 8 }} role="status">
      <span>
        {progressLabel} <b>{uploadPct}%</b>
      </span>
      <ProgressBar label={progressLabel} value={uploadPct} />
    </div>
  );

  return (
    <FileDropZone
      label={videoOnly ? tr(I18N_KEYS.DROP_VIDEOS_HERE_CLICK) : tr(I18N_KEYS.DROP_VIDEOS_IMAGES_HERE)}
      accept={videoOnly ? VIDEO_ACCEPT : VIDEO_ACCEPT + ",.jpg,.jpeg,.png,.webp,image/*"}
      multiple
      disabled={disabled}
      onFiles={onUploadFiles}
    >
      {uploadPct !== null ? (
        progress
      ) : (
        <div className={classes.col} style={{ gap: 4 }}>
          <b>
            {tr(I18N_KEYS.DROP)} {videoOnly ? tr(I18N_KEYS.VIDEOS_LOWERCASE) : tr(I18N_KEYS.VIDEOS_OR_IMAGES)}{" "}
            {tr(I18N_KEYS.HERE_CLICK_CHOOSE)}
          </b>
          <span className={joinClasses(classes.small, classes.muted)}>
            MP4, MOV, MKV, AVI, M4V, WEBM{videoOnly ? "" : ", JPG, PNG, WEBP"}
          </span>
        </div>
      )}
    </FileDropZone>
  );
}
