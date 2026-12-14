import { I18N_KEYS, locale, tr, translateExternalText } from "@/shared/i18n";
import type { State } from "@/shared/types";
import { useEffect, useId, useState } from "react";
import { api } from "@/shared/api";
import type { CustomWatermarkScript } from "../utils/custom-scripts";

type Props = {
  endpoint: string;
  initialScripts: readonly CustomWatermarkScript[];
  onScriptsUpdated?: (scripts: CustomWatermarkScript[], renamedName?: string) => void;
  onClose: () => void;
};

/** Modal displaying registered static watermark removal scripts with inline rename support. */
export function ManageScriptsModal({ endpoint, initialScripts, onScriptsUpdated, onClose }: Props) {
  const titleId: string = useId();
  const [scripts, setScripts]: State<readonly CustomWatermarkScript[]> =
    useState<readonly CustomWatermarkScript[]>(initialScripts);
  const [loading, setLoading]: State<boolean> = useState(true);
  const [error, setError]: State<string | null> = useState<string | null>(null);
  const [editingId, setEditingId]: State<string | null> = useState<string | null>(null);
  const [draftName, setDraftName]: State<string> = useState("");
  const [savingId, setSavingId]: State<string | null> = useState<string | null>(null);

  useEffect(() => {
    setScripts(initialScripts);
  }, [initialScripts]);

  useEffect(() => {
    let cancelled: boolean = false;
    setLoading(true);
    setError(null);
    api<{ scripts?: CustomWatermarkScript[] }>(`${endpoint}/scripts`)
      .then((res) => {
        if (!cancelled && Array.isArray(res?.scripts)) setScripts(res.scripts);
      })
      .catch((err) => {
        if (!cancelled) setError(err instanceof Error ? err.message : tr(I18N_KEYS.COULD_NOT_LOAD_SCRIPTS));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [endpoint]);

  useEffect(() => {
    const onKey: (e: KeyboardEvent) => void = (e: KeyboardEvent) => {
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

  const startRename: (script: CustomWatermarkScript) => void = (script: CustomWatermarkScript) => {
    setEditingId(script.id);
    setDraftName(script.name);
    setError(null);
  };

  const cancelRename: () => void = () => {
    if (savingId) return;
    setEditingId(null);
    setDraftName("");
    setError(null);
  };

  const submitRename: (script: CustomWatermarkScript) => Promise<void> = async (script: CustomWatermarkScript) => {
    const trimmed: string = draftName.trim();
    if (!trimmed) {
      setError(tr(I18N_KEYS.ENTER_WATERMARK_TYPE_NAME));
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
      const res: { script: CustomWatermarkScript; scripts: CustomWatermarkScript[] } = await api<{
        script: CustomWatermarkScript;
        scripts: CustomWatermarkScript[];
      }>(`${endpoint}/scripts/${encodeURIComponent(script.id)}`, { method: "PATCH", json: { name: trimmed } });
      const nextList: CustomWatermarkScript[] = Array.isArray(res?.scripts)
        ? res.scripts
        : scripts.map((s) => (s.id === script.id ? res.script : s));
      setScripts(nextList);
      setEditingId(null);
      setDraftName("");
      onScriptsUpdated?.(nextList, res.script?.name ?? trimmed);
    } catch (err) {
      const msg: string = err instanceof Error ? err.message : tr(I18N_KEYS.COULD_NOT_RENAME_WATERMARK);
      if (msg === "Not found" || msg.includes("404")) {
        setError(tr(I18N_KEYS.RENAME_API_NOT_LOADED));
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
      onClick={(e) => {
        if (e.target === e.currentTarget && !savingId) onClose();
      }}
    >
      <div className="modal wm-scripts-modal">
        <header className="bar">
          <h2 id={titleId}>{tr(I18N_KEYS.WATERMARK_SCRIPTS)}</h2>
          <span className="badge">{scripts.length}</span>
          <span className="grow" />
          <button
            type="button"
            className="close"
            aria-label={tr(I18N_KEYS.CLOSE)}
            disabled={Boolean(savingId)}
            onClick={onClose}
          >
            ✕
          </button>
        </header>

        <p className="small muted" style={{ margin: "0 0 12px" }}>
          {tr(I18N_KEYS.STATIC_WATERMARK_REMOVAL_SCRIPTS)}
        </p>

        {error && (
          <p className="error" style={{ margin: "0 0 12px" }}>
            {error}
          </p>
        )}

        <div className="modal-scroll">
          {!scripts.length ? (
            <p className="small muted" style={{ margin: 0 }}>
              {loading ? tr(I18N_KEYS.LOADING_SCRIPTS) : tr(I18N_KEYS.NO_STATIC_WATERMARK_SCRIPTS)}
            </p>
          ) : (
            <div className="wm-scripts-list" role="list">
              {scripts.map((script) => {
                const isExported: boolean = script.source === "exported";
                const isEditing: boolean = editingId === script.id;
                const isSaving: boolean = savingId === script.id;
                const createdLabel: string | null = script.createdAt
                  ? new Date(script.createdAt).toLocaleString(locale())
                  : null;
                const updatedLabel: string | null = script.updatedAt
                  ? new Date(script.updatedAt).toLocaleString(locale())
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
                            aria-label={tr(I18N_KEYS.RENAME_WATERMARK_TYPE_VALUE1, { value1: script.id })}
                            value={draftName}
                            maxLength={60}
                            disabled={isSaving}
                            autoFocus
                            onChange={(e) => setDraftName(e.target.value)}
                          />
                          <button
                            type="submit"
                            className="wm-btn-ok wm-q-action"
                            disabled={isSaving || !draftName.trim()}
                          >
                            {isSaving ? tr(I18N_KEYS.SAVING) : tr(I18N_KEYS.SAVE)}
                          </button>
                          <button type="button" className="wm-q-action" disabled={isSaving} onClick={cancelRename}>
                            {tr(I18N_KEYS.CANCEL)}
                          </button>
                        </form>
                      ) : (
                        <>
                          <b>{script.name}</b>
                          <span className={"badge " + (isExported ? "published" : "light")}>
                            {isExported ? tr(I18N_KEYS.AUTO_EXPORTED) : tr(I18N_KEYS.BUILT_IN)}
                          </span>
                          {script.version && script.version > 1 && (
                            <span className="badge scheduled">v{script.version}</span>
                          )}
                          <span className="grow" />
                          <span className="small muted">
                            {script.logCollapses.length} {tr(I18N_KEYS.STEPS)}
                          </span>
                          <button
                            type="button"
                            className="wm-q-action"
                            disabled={Boolean(savingId)}
                            onClick={() => startRename(script)}
                          >
                            {tr(I18N_KEYS.RENAME)}
                          </button>
                        </>
                      )}
                    </div>
                    <code className="wm-script-path">{script.scriptFile}</code>
                    {script.description && (
                      <p className="small muted" style={{ margin: 0 }}>
                        {translateExternalText(script.description)}
                      </p>
                    )}
                    {(createdLabel || updatedLabel) && (
                      <span className="small muted">
                        {createdLabel ? tr(I18N_KEYS.EXPORTED_VALUE1, { value1: createdLabel }) : ""}
                        {createdLabel && updatedLabel ? " · " : ""}
                        {updatedLabel ? tr(I18N_KEYS.UPDATED_VALUE1, { value1: updatedLabel }) : ""}
                      </span>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <footer className="row" style={{ justifyContent: "flex-end" }}>
          <button type="button" disabled={Boolean(savingId)} onClick={onClose}>
            {tr(I18N_KEYS.CLOSE)}
          </button>
        </footer>
      </div>
    </div>
  );
}
