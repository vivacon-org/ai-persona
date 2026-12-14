import { useId, type ComponentProps, type ReactNode } from "react";
import type { AntigravityModel } from "./types";
import { MediaInput } from "./MediaInput";

export function WatermarkSetup({
  media, processorFields, running, canStart, pendingCount, onStart, onStop,
}: {
  media: ComponentProps<typeof MediaInput>;
  processorFields: ReactNode;
  running: boolean;
  canStart: boolean;
  pendingCount: number;
  onStart: () => void;
  onStop: () => void;
}) {
  const titleId = useId();
  return (
    <section className="panel wm-setup" aria-labelledby={titleId}>
      <h2 id={titleId} style={{ marginTop: 0 }}>1. Add media and configure removal</h2>
      <MediaInput {...media} />
      <div className="wm-fields">
        {processorFields}
      </div>
      <p className="small muted" style={{ margin: "10px 0 14px" }}>Processes one item at a time in list order.</p>
      <div className="row">
        <button type="button" className="primary grow" disabled={!canStart} onClick={onStart}>
          {running ? (
            <><span className="spinner" /> <span className="status-label">Processing queue…</span></>
          ) : pendingCount > 1 ? `Remove watermark (${pendingCount} items)` : "Remove watermark"}
        </button>
        {running && <button type="button" className="danger" onClick={onStop}>Stop queue</button>}
      </div>
    </section>
  );
}

export function AntigravityFields({ models, modelId, onModelChange, efforts, effort, onEffortChange, running, loaded }: {
  models: AntigravityModel[];
  modelId: string;
  onModelChange: (id: string) => void;
  efforts: string[];
  effort: string;
  onEffortChange: (effort: string) => void;
  running: boolean;
  loaded: boolean;
}) {
  const modelField = useId();
  const effortField = useId();
  return (
    <>
      <div>
        <label htmlFor={modelField}>Antigravity model</label>
        <select id={modelField} value={modelId} disabled={running || !models.length} onChange={(event) => onModelChange(event.target.value)}>
          {models.length ? models.map((model) => <option key={model.id} value={model.id}>{model.name}</option>)
            : <option value="">{loaded ? "No Antigravity models available" : "Loading Antigravity models…"}</option>}
        </select>
      </div>
      {efforts.length > 0 && (
        <div>
          <label htmlFor={effortField}>Reasoning effort</label>
          <select id={effortField} value={effort} disabled={running} onChange={(event) => onEffortChange(event.target.value)}>
            {efforts.map((value) => <option key={value} value={value}>{value === "xhigh" ? "EXTRA" : value.toUpperCase()}</option>)}
          </select>
        </div>
      )}
    </>
  );
}
