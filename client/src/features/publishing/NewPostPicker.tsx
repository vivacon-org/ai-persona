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
        {ready.map((result) => {
          const selectedIndex = chosen.indexOf(result.id);
          return (
            <button type="button" key={result.id} className={"pick " + (selectedIndex >= 0 ? "selected" : "")} aria-pressed={selectedIndex >= 0}
              onClick={() => setChosen(selectedIndex >= 0 ? chosen.filter((selectedId) => selectedId !== result.id) : [...chosen, result.id].slice(0, 10))}>
              <ResultMedia file={result.file} alt={`Good Flow result${selectedIndex >= 0 ? `, number ${selectedIndex + 1} in the post` : ""}`} />
              {selectedIndex >= 0 && <span className="order">{selectedIndex + 1}</span>}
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
