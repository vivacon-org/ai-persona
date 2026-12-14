import { MediaThumbnail, resultPreview } from "@/shared/components/media-popup";
import { useState } from "react";
import type { FlowResult } from "@/features/studio";
import { Modal } from "@/shared/components/components";

/** Picks reviewed media in order for a new post or carousel. */
export function NewPostPicker({ ready, onClose, onCreate }: { ready: FlowResult[]; onClose: () => void; onCreate: (ids: string[]) => void }) {
  const [chosen, setChosen] = useState<string[]>([]);
  const media = ready.map((r, index) => resultPreview(r.file, `approved Flow result ${index + 1}`));
  return (
    <Modal title="New post" onClose={onClose}>
      <header className="bar">
        <h2>New post</h2>
        <span className="small muted">Choose up to 10 photos or videos in posting order.</span>
        <div className="grow" />
        <button className="close" onClick={onClose} aria-label="Close">✕</button>
      </header>
      <div className="pickgrid modal-scroll">
        {ready.map((r, index) => {
          const n = chosen.indexOf(r.id);
          return (
            <div key={r.id} className={"pick col" + (n >= 0 ? " selected" : "")}>
              <MediaThumbnail items={media} index={index} />
              {n >= 0 && <span className="order">{n + 1}</span>}
              <button type="button" aria-pressed={n >= 0} aria-label={`Select Flow result ${index + 1} for the post`}
                disabled={n < 0 && chosen.length >= 10}
                onClick={() => setChosen((current) => current.includes(r.id) ? current.filter((id) => id !== r.id) : [...current, r.id].slice(0, 10))}>
                {n >= 0 ? "Remove" : "Add to post"}
              </button>
            </div>
          );
        })}
      </div>
      <footer className="bar">
        <div className="grow" />
        <button className="primary" disabled={!chosen.length} onClick={() => onCreate(chosen)}>
          Create{chosen.length > 1 ? ` carousel of ${chosen.length}` : " post"}
        </button>
      </footer>
    </Modal>
  );
}
