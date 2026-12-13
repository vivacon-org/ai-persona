import { useId, useRef, useState } from "react";

const VIDEO_ACCEPT = ".mp4,.mov,.mkv,.avi,.m4v,.webm,video/*";

interface Props {
  videoOnly?: boolean;
  disabled: boolean;
  uploadLabel: string | null;
  uploadPct: number | null;
  fetchingUrl: boolean;
  onUploadFiles: (files: File[]) => void;
  onFetchUrl: (url: string) => Promise<boolean>;
}

/** Combined media adder: drag-and-drop / browse multiple local files OR paste internet URLs into the same queue. */
export function MediaInput({ videoOnly, disabled, uploadLabel, uploadPct, fetchingUrl, onUploadFiles, onFetchUrl }: Props) {
  const urlId = useId();
  const pasteHelpId = useId();
  const [method, setMethod] = useState<"upload" | "url">("upload");
  const [dragOver, setDragOver] = useState(false);
  const [url, setUrl] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);

  const pickFiles = (list: FileList | null | undefined) => {
    if (!list?.length || disabled) return;
    onUploadFiles(Array.from(list));
  };

  const pasteImages = (event: React.ClipboardEvent<HTMLInputElement>) => {
    if (disabled || fetchingUrl) return;
    const images = Array.from(event.clipboardData.files).filter((file) => file.type.startsWith("image/"));
    if (!images.length) return;
    event.preventDefault();
    onUploadFiles(images);
  };

  const submitUrl = async (event: React.FormEvent) => {
    event.preventDefault();
    if (disabled || fetchingUrl || !url.trim()) return;
    const added = await onFetchUrl(url.trim());
    if (added) setUrl("");
  };

  return (
    <div className="col" style={{ gap: 12 }}>
      <div className="chips filters" role="tablist" aria-label="Media source" style={{ margin: 0 }}>
        <button
          type="button"
          role="tab"
          aria-selected={method === "upload"}
          className={"chip action" + (method === "upload" ? " on" : "")}
          disabled={disabled}
          onClick={() => setMethod("upload")}
        >
          Upload files
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={method === "url"}
          className={"chip action" + (method === "url" ? " on" : "")}
          disabled={disabled}
          onClick={() => setMethod("url")}
        >
          Add from URL
        </button>
      </div>

      {method === "upload" ? (
        <div
          className={"drop" + (dragOver ? " over" : "") + (disabled ? " wm-disabled" : "")}
          role="button"
          tabIndex={disabled ? -1 : 0}
          aria-label={videoOnly ? "Drop videos here, or click to browse" : "Drop videos or images here, or click to browse"}
          onClick={() => !disabled && inputRef.current?.click()}
          onKeyDown={(event) => { if (!disabled && (event.key === "Enter" || event.key === " ")) { event.preventDefault(); inputRef.current?.click(); } }}
          onDragEnter={(event) => { event.preventDefault(); if (!disabled) setDragOver(true); }}
          onDragOver={(event) => { event.preventDefault(); if (!disabled) setDragOver(true); }}
          onDragLeave={(event) => { event.preventDefault(); setDragOver(false); }}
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
              <span>{uploadLabel ?? "Uploading media…"} <b>{uploadPct}%</b></span>
              <div className="bar-track"><div className="bar-fill" style={{ width: `${uploadPct}%` }} /></div>
            </div>
          ) : (
            <div className="col" style={{ gap: 4 }}>
              <b>Drop {videoOnly ? "videos" : "videos or images"} here, or click to choose</b>
              <span className="small muted">MP4, MOV, MKV, AVI, M4V, WEBM{videoOnly ? "" : ", JPG, PNG, WEBP"}</span>
            </div>
          )}
        </div>
      ) : (
        <form className="col" style={{ gap: 8 }} onSubmit={(event) => void submitUrl(event)}>
          <label htmlFor={urlId} style={{ marginTop: 0 }}>{videoOnly ? "Video URL" : "Video or image URL"}</label>
          <div className="row" style={{ flexWrap: "nowrap" }}>
            <input
              id={urlId}
              className="grow"
              type="url"
              value={url}
              onChange={(event) => setUrl(event.target.value)}
              onPaste={videoOnly ? undefined : pasteImages}
              placeholder="https://youtube.com/watch?v=... or Facebook / direct link"
              aria-describedby={videoOnly ? undefined : pasteHelpId}
              disabled={disabled || fetchingUrl}
              autoComplete="off"
              spellCheck={false}
            />
            <button type="submit" className="primary" disabled={disabled || fetchingUrl || !url.trim()}>
              {fetchingUrl ? <><span className="spinner" /> <span className="status-label">Adding…</span></> : "Add URL"}
            </button>
          </div>
          {!videoOnly && <span id={pasteHelpId} className="small muted">
            To add a copied image, focus this field and press Ctrl+V or ⌘V.
          </span>}
          {uploadPct !== null && (
            <div className="col" style={{ gap: 8 }} role="status">
              <span>{uploadLabel ?? "Uploading media…"} <b>{uploadPct}%</b></span>
              <div className="bar-track"><div className="bar-fill" style={{ width: `${uploadPct}%` }} /></div>
            </div>
          )}
          <span className="small muted">
            Supports <b>YouTube</b>, <b>TikTok</b>, <b>Instagram</b>, <b>Facebook</b>, <b>X</b>, <b>Reddit</b>, <b>Pinterest</b>, <b>Vimeo</b>, and direct {videoOnly ? "video" : "video/image"} URLs (public links, ≤ 500 MB).
          </span>
        </form>
      )}
    </div>
  );
}
