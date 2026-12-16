import classes from "../styles/classes";
import { joinClasses } from "@/shared/styles/join-classes";
import { I18N_KEYS, tr } from "@/shared/i18n";
import type { State } from "@/shared/types";
import { useId, useState, type ReactNode } from "react";
import { Button, FileDropZone, ProgressBar, Spinner, TabList } from "@/shared/components";

const VIDEO_ACCEPT: ".mp4,.mov,.mkv,.avi,.m4v,.webm,video/*" = ".mp4,.mov,.mkv,.avi,.m4v,.webm,video/*";

type Props = {
  videoOnly?: boolean;
  disabled: boolean;
  uploadLabel: string | null;
  uploadPct: number | null;
  fetchingUrl: boolean;
  onUploadFiles: (files: File[]) => void;
  onFetchUrl: (url: string) => Promise<boolean>;
};

/** Combined media adder: drag-and-drop / browse multiple local files OR paste internet URLs into the same queue. */
export function MediaInput({
  videoOnly,
  disabled,
  uploadLabel,
  uploadPct,
  fetchingUrl,
  onUploadFiles,
  onFetchUrl,
}: Props) {
  const sourceTabs: string = useId();
  const urlId: string = useId();
  const pasteHelpId: string = useId();
  const [method, setMethod]: State<"url" | "upload"> = useState<"upload" | "url">("upload");
  const [url, setUrl]: State<string> = useState("");
  const progressLabel: string = uploadLabel ?? tr(I18N_KEYS.UPLOADING_MEDIA);
  const progress: ReactNode = uploadPct !== null && (
    <div className={classes.col} style={{ gap: 8 }} role="status">
      <span>
        {progressLabel} <b>{uploadPct}%</b>
      </span>
      <ProgressBar label={progressLabel} value={uploadPct} />
    </div>
  );

  const pasteImages: (event: React.ClipboardEvent<HTMLInputElement>) => void = (
    event: React.ClipboardEvent<HTMLInputElement>,
  ) => {
    if (disabled || fetchingUrl) return;
    const images: File[] = Array.from(event.clipboardData.files).filter((file) => file.type.startsWith("image/"));
    if (!images.length) return;
    event.preventDefault();
    onUploadFiles(images);
  };

  const submitUrl: (event: React.FormEvent) => Promise<void> = async (event: React.FormEvent) => {
    event.preventDefault();
    if (disabled || fetchingUrl || !url.trim()) return;
    const added: boolean = await onFetchUrl(url.trim());
    if (added) setUrl("");
  };

  return (
    <div className={classes.col} style={{ gap: 12 }}>
      <TabList<"upload" | "url">
        id={sourceTabs}
        className={classes.wmMediaTabs}
        label={tr(I18N_KEYS.MEDIA_SOURCE)}
        disabled={disabled}
        value={method}
        onChange={setMethod}
        options={[
          { value: "upload", label: tr(I18N_KEYS.UPLOAD_FILES) },
          { value: "url", label: tr(I18N_KEYS.ADD_FROM_URL) },
        ]}
      />

      <div
        id={`${sourceTabs}-upload-panel`}
        role="tabpanel"
        aria-labelledby={`${sourceTabs}-upload-tab`}
        hidden={method !== "upload"}
      >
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
      </div>
      <div
        id={`${sourceTabs}-url-panel`}
        role="tabpanel"
        aria-labelledby={`${sourceTabs}-url-tab`}
        hidden={method !== "url"}
      >
        <form className={classes.col} style={{ gap: 8 }} onSubmit={(event) => void submitUrl(event)}>
          <label htmlFor={urlId} style={{ marginTop: 0 }}>
            {videoOnly ? tr(I18N_KEYS.VIDEO_URL) : tr(I18N_KEYS.VIDEO_OR_IMAGE_URL)}
          </label>
          <div className={classes.row} style={{ flexWrap: "nowrap" }}>
            <input
              id={urlId}
              className={classes.grow}
              type="url"
              value={url}
              onChange={(event) => setUrl(event.target.value)}
              onPaste={videoOnly ? undefined : pasteImages}
              placeholder={tr(I18N_KEYS.HTTPS_YOUTUBE_COM_WATCH)}
              aria-describedby={videoOnly ? undefined : pasteHelpId}
              disabled={disabled || fetchingUrl}
              autoComplete="off"
              spellCheck={false}
            />
            <Button type="submit" variant="primary" disabled={disabled || fetchingUrl || !url.trim()}>
              {fetchingUrl ? (
                <>
                  <Spinner /> <span className={classes.statusLabel}>{tr(I18N_KEYS.ADDING)}</span>
                </>
              ) : (
                tr(I18N_KEYS.ADD_URL)
              )}
            </Button>
          </div>
          {!videoOnly && (
            <span id={pasteHelpId} className={joinClasses(classes.small, classes.muted)}>
              {tr(I18N_KEYS.ADD_COPIED_IMAGE_FOCUS)}
            </span>
          )}
          {progress}
          <span className={joinClasses(classes.small, classes.muted)}>
            {tr(I18N_KEYS.SUPPORTS)} <b>{tr(I18N_KEYS.YOUTUBE)}</b>, <b>{tr(I18N_KEYS.TIKTOK)}</b>,{" "}
            <b>{tr(I18N_KEYS.INSTAGRAM)}</b>, <b>{tr(I18N_KEYS.FACEBOOK)}</b>, <b>X</b>, <b>{tr(I18N_KEYS.REDDIT)}</b>,{" "}
            <b>{tr(I18N_KEYS.PINTEREST)}</b>, <b>{tr(I18N_KEYS.VIMEO)}</b>
            {tr(I18N_KEYS.AND_DIRECT)} {videoOnly ? tr(I18N_KEYS.VIDEO_LOWERCASE) : tr(I18N_KEYS.VIDEO_IMAGE)}{" "}
            {tr(I18N_KEYS.URLS_PUBLIC_LINKS_500)}
          </span>
        </form>
      </div>
    </div>
  );
}
