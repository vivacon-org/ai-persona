import { useEffect, useId, useState } from "react";
import { api } from "../../client/api";
import type { CustomWatermarkScript } from "../custom-scripts";

interface Props {
  endpoint: string;
  initialScripts: readonly CustomWatermarkScript[];
  onScriptsUpdated?: (scripts: CustomWatermarkScript[], renamedName?: string) => void;
  onClose: () => void;
}

/** Modal displaying registered static watermark removal scripts with inline rename support. */
export function ManageScriptsModal({ endpoint, initialScripts, onScriptsUpdated, onClose }: Props) {
  const titleId = useId();
  const [scripts, setScripts] = useState<readonly CustomWatermarkScript[]>(initialScripts);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draftName, setDraftName] = useState("");
  const [savingId, setSavingId] = useState<string | null>(null);

  useEffect(() => {
    setScripts(initialScripts);
  }, [initialScripts]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    api<{ scripts?: CustomWatermarkScript[] }>(`${endpoint}/scripts`)
      .then((res) => {
        if (!cancelled && Array.isArray(res?.scripts)) setScripts(res.scripts);
      })
      .catch((err) => {
        if (!cancelled) setError(err instanceof Error ? err.message : "Could not load scripts.");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => { cancelled = true; };
  }, [endpoint]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (editingId) {
        if (!savingId) {
          setEditingId(null);
          setDraftName("");
          setError(null);
        }
        return;
      }
      onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [editingId, savingId, onClose]);

  const startRename = (script: CustomWatermarkScript) => {
    setEditingId(script.id);
    setDraftName(script.name);
    setError(null);
  };

  const cancelRename = () => {
    if (savingId) return;
    setEditingId(null);
    setDraftName("");
    setError(null);
  };

  const submitRename = async (script: CustomWatermarkScript) => {
    const trimmed = draftName.trim();
    if (!trimmed) {
      setError("Enter a watermark type name.");
      return;
    }
    if (trimmed === script.name) {
      setEditingId(null);
      setDraftName("");
      setError(null);
      return;
    }
    setSavingId(script.id);
    setError(null);
    try {
      const res = await api<{ script: CustomWatermarkScript; scripts: CustomWatermarkScript[] }>(
        `${endpoint}/scripts/${encodeURIComponent(script.id)}`,
        { method: "PATCH", json: { name: trimmed } },
      );
      const nextList = Array.isArray(res?.scripts)
        ? res.scripts
        : scripts.map((s) => (s.id === script.id ? res.script : s));
      setScripts(nextList);
      setEditingId(null);
      setDraftName("");
      onScriptsUpdated?.(nextList, res.script?.name ?? trimmed);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Could not rename watermark type.";
      if (msg === "Not found" || msg.includes("404")) {
        setError("Rename API is not loaded on the running server. Restart the local Node server (npm start) and try again.");
      } else {
        setError(msg);
      }
    } finally {
      setSavingId(null);
    }
  };

  return (
    <div
      className="modal-bg"
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      onClick={(e) => { if (e.target === e.currentTarget && !savingId) onClose(); }}
    >
      <div className="modal wm-scripts-modal">
        <header className="bar">
          <h2 id={titleId}>Watermark scripts</h2>
          <span className="badge">{scripts.length}</span>
          <span className="grow" />
          <button type="button" className="close" aria-label="Close" disabled={Boolean(savingId)} onClick={onClose}>✕</button>
        </header>

        <p className="small muted" style={{ margin: "0 0 12px" }}>
          Static watermark removal scripts currently available in the workspace source (built-in and auto-exported from General). You can rename any watermark type below.
        </p>

        {error && <p className="error" style={{ margin: "0 0 12px" }}>{error}</p>}

        <div className="modal-scroll">
          {!scripts.length ? (
            <p className="small muted" style={{ margin: 0 }}>
              {loading ? "Loading scripts…" : "No static watermark scripts registered yet."}
            </p>
          ) : (
            <div className="wm-scripts-list" role="list">
              {scripts.map((script) => {
                const isExported = script.source === "exported";
                const isEditing = editingId === script.id;
                const isSaving = savingId === script.id;
                const createdLabel = script.createdAt
                  ? new Date(script.createdAt).toLocaleString()
                  : null;
                const updatedLabel = script.updatedAt
                  ? new Date(script.updatedAt).toLocaleString()
                  : null;
                return (
                  <div key={script.id} className="wm-script-card" role="listitem">
                    <div className="row" style={{ gap: 8 }}>
                      <span className="badge draft">{script.id}</span>
                      {isEditing ? (
                        <form
                          className="row grow"
                          style={{ gap: 6, flexWrap: "nowrap" }}
                          onSubmit={(e) => {
                            e.preventDefault();
                            void submitRename(script);
                          }}
                        >
                          <input
                            type="text"
                            className="grow"
                            aria-label={`Rename watermark type ${script.id}`}
                            value={draftName}
                            maxLength={60}
                            disabled={isSaving}
                            autoFocus
                            onChange={(e) => setDraftName(e.target.value)}
                          />
                          <button type="submit" className="wm-btn-ok wm-q-action" disabled={isSaving || !draftName.trim()}>
                            {isSaving ? "Saving…" : "Save"}
                          </button>
                          <button type="button" className="wm-q-action" disabled={isSaving} onClick={cancelRename}>
                            Cancel
                          </button>
                        </form>
                      ) : (
                        <>
                          <b>{script.name}</b>
                          <span className={"badge " + (isExported ? "published" : "light")}>
                            {isExported ? "Auto-exported" : "Built-in"}
                          </span>
                          {script.version && script.version > 1 && (
                            <span className="badge scheduled">v{script.version}</span>
                          )}
                          <span className="grow" />
                          <span className="small muted">{script.logCollapses.length} steps</span>
                          <button
                            type="button"
                            className="wm-q-action"
                            disabled={Boolean(savingId)}
                            onClick={() => startRename(script)}
                          >
                            Rename
                          </button>
                        </>
                      )}
                    </div>
                    <code className="wm-script-path">{script.scriptFile}</code>
                    {script.description && (
                      <p className="small muted" style={{ margin: 0 }}>{script.description}</p>
                    )}
                    {(createdLabel || updatedLabel) && (
                      <span className="small muted">
                        {createdLabel ? `Exported: ${createdLabel}` : ""}
                        {createdLabel && updatedLabel ? " · " : ""}
                        {updatedLabel ? `Updated: ${updatedLabel}` : ""}
                      </span>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <footer className="row" style={{ justifyContent: "flex-end" }}>
          <button type="button" disabled={Boolean(savingId)} onClick={onClose}>Close</button>
        </footer>
      </div>
    </div>
  );
}
