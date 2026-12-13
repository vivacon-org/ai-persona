import { ResultStatus } from "@/shared/lib/result-status";
import { useEffect, useRef, useState } from "react";
import { typing } from "@/shared/api/api";
import type { CandidateView, FlowResult } from "./api";
import { IgImage, Modal, ResultMedia } from "@/shared/components/components";

/** Instagram accepts shapes from 4:5 (tall) to 1.91:1 (wide). */
export const shapeOk = (r: FlowResult) => !r.width || !r.height || (r.width / r.height >= 0.79 && r.width / r.height <= 1.92);

export function ResultButtons({ r, busy, inPost, onStatus, onRemove, onPublish }: {
  r: FlowResult; busy: boolean; inPost?: boolean; onStatus: (s: FlowResult["status"]) => void; onRemove?: () => void; onPublish?: () => void;
}) {
  if (r.status === ResultStatus.GOOD) {
    return (
      <>
        <span className="badge hot status-label">Approved</span>
        <button disabled={busy || inPost} title={inPost ? "In a post — discard the post in Posts first" : undefined}
          onClick={() => onStatus(ResultStatus.PENDING)}>Undo</button>
        {onPublish && <button onClick={onPublish}>Post →</button>}
      </>
    );
  }
  if (r.status === ResultStatus.DISCARDED) {
    return (
      <>
        <span className="badge status-label">Discarded</span>
        <button disabled={busy} onClick={() => onStatus(ResultStatus.PENDING)}>Undo</button>
        {onRemove && (
          <button className="danger quiet" disabled={busy} title="Delete file permanently"
            onClick={onRemove}>Delete</button>
        )}
      </>
    );
  }
  return (
    <>
      <button className="primary" disabled={busy} onClick={() => onStatus(ResultStatus.GOOD)}>Approve</button>
      <button className="danger" disabled={busy} onClick={() => onStatus(ResultStatus.DISCARDED)}>Discard</button>
    </>
  );
}

/** Reference and Flow image side by side. Keys: G good, D discard, U undo, ← → other images, Esc close. */
export function Compare({ c, rid, busy, onMove, onClose, onStatus }: {
  c: CandidateView; rid: string; busy: boolean; onMove: (rid: string) => void; onClose: () => void; onStatus: (rid: string, s: FlowResult["status"]) => void;
}) {
  const i = Math.max(0, c.results.findIndex((r) => r.id === rid));
  const r = c.results[i];
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (typing(e) || busy || !r) return;
      const k = e.key.toLowerCase();
      if (k === "g") onStatus(r.id, ResultStatus.GOOD);
      else if (k === "d") onStatus(r.id, ResultStatus.DISCARDED);
      else if (k === "u") onStatus(r.id, ResultStatus.PENDING);
      else if (k === "arrowright") {
        const next = c.results[(i + 1) % c.results.length];
        if (next) onMove(next.id);
      } else if (k === "arrowleft") {
        const prev = c.results[(i - 1 + c.results.length) % c.results.length];
        if (prev) onMove(prev.id);
      } else return;
      e.preventDefault();
    };
    addEventListener("keydown", key);
    return () => removeEventListener("keydown", key);
  }, [r, i, busy]);
  if (!r) return null;
  const ref = c.media[r.mediaIndex ?? c.mediaIndex];
  return (
    <Modal title="Compare" onClose={onClose} wide>
      <header className="bar">
        <h2>Image {i + 1} of {c.results.length}</h2>
        <span className="small muted">Keys: G good · D discard · U undo · ← → next · Esc close</span>
        <div className="grow" />
        <button className="close" onClick={onClose} aria-label="Close">✕</button>
      </header>
      <div className="compare">
        <figure><IgImage item={ref} title="Reference (trend post)" /><figcaption className="small muted">Reference</figcaption></figure>
        <figure className={"result " + r.status}>
          <ResultMedia file={r.file} alt="Flow result" />
          <figcaption className="row">
            <span className="small muted grow">Flow{r.width ? ` · ${r.width}×${r.height}` : ""}{!shapeOk(r) ? " · shape not allowed on Instagram" : ""}</span>
            <ResultButtons r={r} busy={busy} onStatus={(s) => onStatus(r.id, s)} />
          </figcaption>
        </figure>
      </div>
    </Modal>
  );
}

export function DropZone({ busy, onFiles }: { busy: boolean; onFiles: (f: FileList | File[]) => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  return (
    <div className={"drop " + (over ? "over" : "")} role="button" tabIndex={0} onClick={() => input.current?.click()}
      onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && (e.preventDefault(), input.current?.click())}
      onDragOver={(e) => { e.preventDefault(); setOver(true); }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => { e.preventDefault(); setOver(false); if (e.dataTransfer.files.length) onFiles(e.dataTransfer.files); }}>
      {busy ? "Converting and uploading…" : "Drop Flow images or videos here, paste (Ctrl+V), or click to choose (PNG, JPG, WEBP saved as JPEG; MP4, MOV; 25 MB max)"}
      <input ref={input} type="file" accept="image/png,image/jpeg,image/webp,video/mp4,video/quicktime" multiple hidden
        onChange={(e) => {
          if (e.target.files?.length) onFiles(e.target.files);
          e.target.value = "";
        }} />
    </div>
  );
}
