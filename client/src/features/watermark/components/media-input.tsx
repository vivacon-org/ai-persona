import { I18N_KEYS, tr } from "@/shared/i18n";
import type { State } from "@/shared/types";
import { useId, useRef, useState } from "react";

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
  const urlId: string = useId();
  const pasteHelpId: string = useId();
  const [method, setMethod]: State<"url" | "upload"> = useState<"upload" | "url">("upload");
  const [dragOver, setDragOver]: State<boolean> = useState(false);
  const [url, setUrl]: State<string> = useState("");
  const inputRef: import("react").RefObject<HTMLInputElement | null> = useRef<HTMLInputElement>(null);

  const pickFiles: (list: FileList | null | undefined) => void = (list: FileList | null | undefined) => {
    if (!list?.length || disabled) return;
    onUploadFiles(Array.from(list));
  };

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
    <div className="col" style={{ gap: 12 }}>
      <div className="chips filters" role="tablist" aria-label={tr(I18N_KEYS.MEDIA_SOURCE)} style={{ margin: 0 }}>
        <button
          type="button"
          role="tab"
          aria-selected={method === "upload"}
          className={"chip action" + (method === "upload" ? " " + "on" : "")}
          disabled={disabled}
          onClick={() => setMethod("upload")}
        >
          {tr(I18N_KEYS.UPLOAD_FILES)}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={method === "url"}
          className={"chip action" + (method === "url" ? " " + "on" : "")}
          disabled={disabled}
          onClick={() => setMethod("url")}
        >
          {tr(I18N_KEYS.ADD_FROM_URL)}
        </button>
      </div>

      {method === "upload" ? (
        <div
          className={"drop" + (dragOver ? " " + "over" : "") + (disabled ? " wm-disabled" : "")}
          role="button"
          tabIndex={disabled ? -1 : 0}
          aria-label={videoOnly ? tr(I18N_KEYS.DROP_VIDEOS_HERE_CLICK) : tr(I18N_KEYS.DROP_VIDEOS_IMAGES_HERE)}
          onClick={() => !disabled && inputRef.current?.click()}
          onKeyDown={(event) => {
            if (!disabled && (event.key === "Enter" || event.key === " ")) {
              event.preventDefault();
              inputRef.current?.click();
            }
          }}
          onDragEnter={(event) => {
            event.preventDefault();
            if (!disabled) setDragOver(true);
          }}
          onDragOver={(event) => {
            event.preventDefault();
            if (!disabled) setDragOver(true);
          }}
          onDragLeave={(event) => {
            event.preventDefault();
            setDragOver(false);
          }}
          onDrop={(event) => {
            event.preventDefault();
            setDragOver(false);
            if (!disabled) pickFiles(event.dataTransfer.files);
          }}
        >
          <input
            ref={inputRef}
            type="file"
            accept={videoOnly ? VIDEO_ACCEPT : VIDEO_ACCEPT + ",.jpg,.jpeg,.png,.webp,image/*"}
            multiple
            hidden
            disabled={disabled}
            onChange={(event) => {
              pickFiles(event.target.files);
              event.target.value = "";
            }}
          />
          {uploadPct !== null ? (
            <div className="col" style={{ gap: 8 }}>
              <span>
                {uploadLabel ?? tr(I18N_KEYS.UPLOADING_MEDIA)} <b>{uploadPct}%</b>
              </span>
              <div className="bar-track">
                <div className="bar-fill" style={{ width: `${uploadPct}%` }} />
              </div>
            </div>
          ) : (
            <div className="col" style={{ gap: 4 }}>
              <b>
                {tr(I18N_KEYS.DROP)} {videoOnly ? tr(I18N_KEYS.VIDEOS_LOWERCASE) : tr(I18N_KEYS.VIDEOS_OR_IMAGES)}{" "}
                {tr(I18N_KEYS.HERE_CLICK_CHOOSE)}
              </b>
              <span className="small muted">MP4, MOV, MKV, AVI, M4V, WEBM{videoOnly ? "" : ", JPG, PNG, WEBP"}</span>
            </div>
          )}
        </div>
      ) : (
        <form className="col" style={{ gap: 8 }} onSubmit={(event) => void submitUrl(event)}>
          <label htmlFor={urlId} style={{ marginTop: 0 }}>
            {videoOnly ? tr(I18N_KEYS.VIDEO_URL) : tr(I18N_KEYS.VIDEO_OR_IMAGE_URL)}
          </label>
          <div className="row" style={{ flexWrap: "nowrap" }}>
            <input
              id={urlId}
              className="grow"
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
            <button type="submit" className="primary" disabled={disabled || fetchingUrl || !url.trim()}>
              {fetchingUrl ? (
                <>
                  <span className="spinner" /> <span className="status-label">{tr(I18N_KEYS.ADDING)}</span>
                </>
              ) : (
                tr(I18N_KEYS.ADD_URL)
              )}
            </button>
          </div>
          {!videoOnly && (
            <span id={pasteHelpId} className="small muted">
              {tr(I18N_KEYS.ADD_COPIED_IMAGE_FOCUS)}
            </span>
          )}
          {uploadPct !== null && (
            <div className="col" style={{ gap: 8 }} role="status">
              <span>
                {uploadLabel ?? tr(I18N_KEYS.UPLOADING_MEDIA)} <b>{uploadPct}%</b>
              </span>
              <div className="bar-track">
                <div className="bar-fill" style={{ width: `${uploadPct}%` }} />
              </div>
            </div>
          )}
          <span className="small muted">
            {tr(I18N_KEYS.SUPPORTS)} <b>{tr(I18N_KEYS.YOUTUBE)}</b>, <b>{tr(I18N_KEYS.TIKTOK)}</b>,{" "}
            <b>{tr(I18N_KEYS.INSTAGRAM)}</b>, <b>{tr(I18N_KEYS.FACEBOOK)}</b>, <b>X</b>, <b>{tr(I18N_KEYS.REDDIT)}</b>,{" "}
            <b>{tr(I18N_KEYS.PINTEREST)}</b>, <b>{tr(I18N_KEYS.VIMEO)}</b>
            {tr(I18N_KEYS.AND_DIRECT)} {videoOnly ? tr(I18N_KEYS.VIDEO_LOWERCASE) : tr(I18N_KEYS.VIDEO_IMAGE)}{" "}
            {tr(I18N_KEYS.URLS_PUBLIC_LINKS_500)}
          </span>
        </form>
      )}
    </div>
  );
}
