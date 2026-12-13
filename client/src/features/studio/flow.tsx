import { ResultStatus } from "@/shared/lib/result-status";
import { useEffect, useRef, useState } from "react";
import { typing } from "@/shared/api/api";
import type { CandidateView, FlowResult } from "./api";
import { IgImage, Modal, ResultMedia } from "@/shared/components/components";

/** Instagram accepts shapes from 4:5 (tall) to 1.91:1 (wide). */
export const shapeOk = (result: FlowResult) => !result.width || !result.height || (result.width / result.height >= 0.79 && result.width / result.height <= 1.92);

export function ResultButtons({ r: result, busy, inPost, onStatus, onRemove, onPublish }: {
  r: FlowResult; busy: boolean; inPost?: boolean; onStatus: (status: FlowResult["status"]) => void; onRemove?: () => void; onPublish?: () => void;
}) {
  if (result.status === ResultStatus.GOOD) {
    return (
      <>
        <span className="badge hot status-label">Approved</span>
        <button disabled={busy || inPost} title={inPost ? "In a post — discard the post in Posts first" : undefined}
          onClick={() => onStatus(ResultStatus.PENDING)}>Undo</button>
        {onPublish && <button onClick={onPublish}>Post →</button>}
      </>
    );
  }
  if (result.status === ResultStatus.DISCARDED) {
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
export function Compare({ c: candidate, rid: resultId, busy, onMove, onClose, onStatus }: {
  c: CandidateView; rid: string; busy: boolean; onMove: (resultId: string) => void; onClose: () => void; onStatus: (resultId: string, status: FlowResult["status"]) => void;
}) {
  const currentIndex = Math.max(0, candidate.results.findIndex((item) => item.id === resultId));
  const result = candidate.results[currentIndex];
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (typing(event) || busy || !result) return;
      const pressedKey = event.key.toLowerCase();
      if (pressedKey === "g") onStatus(result.id, ResultStatus.GOOD);
      else if (pressedKey === "d") onStatus(result.id, ResultStatus.DISCARDED);
      else if (pressedKey === "u") onStatus(result.id, ResultStatus.PENDING);
      else if (pressedKey === "arrowright") {
        const nextResult = candidate.results[(currentIndex + 1) % candidate.results.length];
        if (nextResult) onMove(nextResult.id);
      } else if (pressedKey === "arrowleft") {
        const prevResult = candidate.results[(currentIndex - 1 + candidate.results.length) % candidate.results.length];
        if (prevResult) onMove(prevResult.id);
      } else return;
      event.preventDefault();
    };
    addEventListener("keydown", handleKeyDown);
    return () => removeEventListener("keydown", handleKeyDown);
  }, [result, currentIndex, busy]);
  if (!result) return null;
  const referenceMedia = candidate.media[result.mediaIndex ?? candidate.mediaIndex];
  return (
    <Modal title="Compare" onClose={onClose} wide>
      <header className="bar">
        <h2>Image {currentIndex + 1} of {candidate.results.length}</h2>
        <span className="small muted">Keys: G good · D discard · U undo · ← → next · Esc close</span>
        <div className="grow" />
        <button className="close" onClick={onClose} aria-label="Close">✕</button>
      </header>
      <div className="compare">
        <figure><IgImage item={referenceMedia} title="Reference (trend post)" /><figcaption className="small muted">Reference</figcaption></figure>
        <figure className={"result " + result.status}>
          <ResultMedia file={result.file} alt="Flow result" />
          <figcaption className="row">
            <span className="small muted grow">Flow{result.width ? ` · ${result.width}×${result.height}` : ""}{!shapeOk(result) ? " · shape not allowed on Instagram" : ""}</span>
            <ResultButtons r={result} busy={busy} onStatus={(status) => onStatus(result.id, status)} />
          </figcaption>
        </figure>
      </div>
    </Modal>
  );
}

export function DropZone({ busy, onFiles }: { busy: boolean; onFiles: (files: FileList | File[]) => void }) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [isDraggingOver, setIsDraggingOver] = useState(false);
  return (
    <div className={"drop " + (isDraggingOver ? "over" : "")} role="button" tabIndex={0} onClick={() => fileInputRef.current?.click()}
      onKeyDown={(event) => (event.key === "Enter" || event.key === " ") && (event.preventDefault(), fileInputRef.current?.click())}
      onDragOver={(event) => { event.preventDefault(); setIsDraggingOver(true); }}
      onDragLeave={() => setIsDraggingOver(false)}
      onDrop={(event) => { event.preventDefault(); setIsDraggingOver(false); if (event.dataTransfer.files.length) onFiles(event.dataTransfer.files); }}>
      {busy ? "Converting and uploading…" : "Drop Flow images or videos here, paste (Ctrl+V), or click to choose (PNG, JPG, WEBP saved as JPEG; MP4, MOV; 25 MB max)"}
      <input ref={fileInputRef} type="file" accept="image/png,image/jpeg,image/webp,video/mp4,video/quicktime" multiple hidden
        onChange={(event) => {
          if (event.target.files?.length) onFiles(event.target.files);
          event.target.value = "";
        }} />
    </div>
  );
}
