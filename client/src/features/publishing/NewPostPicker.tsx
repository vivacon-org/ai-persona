import { useState } from "react";
import type { FlowResult } from "@/features/studio";
import { Modal, ResultMedia } from "@/shared/components/components";

/** Picks reviewed media in order for a new post or carousel. */
export function NewPostPicker({ ready, onClose, onCreate }: { ready: FlowResult[]; onClose: () => void; onCreate: (ids: string[]) => void }) {
  const [chosen, setChosen] = useState<string[]>([]);
  return (
    <Modal title="New post" onClose={onClose}>
      <header className="bar">
        <h2>New post</h2>
        <span className="small muted">Choose up to 10 photos or videos in posting order.</span>
        <div className="grow" />
        <button className="close" onClick={onClose} aria-label="Close">✕</button>
      </header>
      <div className="pickgrid modal-scroll">
        {ready.map((r) => {
          const n = chosen.indexOf(r.id);
          return (
            <button type="button" key={r.id} className={"pick " + (n >= 0 ? "selected" : "")} aria-pressed={n >= 0}
              onClick={() => setChosen(n >= 0 ? chosen.filter((x) => x !== r.id) : [...chosen, r.id].slice(0, 10))}>
              <ResultMedia file={r.file} alt={`Good Flow result${n >= 0 ? `, number ${n + 1} in the post` : ""}`} />
              {n >= 0 && <span className="order">{n + 1}</span>}
            </button>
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
