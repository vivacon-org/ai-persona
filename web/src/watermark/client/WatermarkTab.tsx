import { canStartWatermarkItem } from "../types";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api } from "../../client/api";
import type { TabProps } from "../../client/App";
import type { AntigravityAccountStatus, AntigravityAuthMode, AntigravityModel, WatermarkItemView, WatermarkStatusView } from "../types";
import { AntigravityBar } from "./AntigravityBar";
import { MediaInput } from "./MediaInput";
import { MediaQueue } from "./MediaQueue";
import { ActivityPanel } from "./ActivityPanel";
import { PreviewModal } from "./PreviewModal";

function defaultAntigravityModel(models: AntigravityModel[]): AntigravityModel | undefined {
  return (
    models.find((m) => /\bneon\b/i.test(`${m.name} ${m.id.replace(/[_-]/g, " ")}`)) ??
    models.find((m) => m.default) ??
    models[0]
  );
}

function uploadOneFile(file: File, onPct: (pct: number) => void): Promise<WatermarkItemView> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", "/api/watermark/upload");
    xhr.setRequestHeader("X-File-Name", encodeURIComponent(file.name));
    xhr.setRequestHeader("Content-Type", "application/octet-stream");
    xhr.upload.onprogress = (ev) => {
      if (ev.lengthComputable) onPct(Math.round((ev.loaded / ev.total) * 100));
    };
    xhr.onload = () => {
      let body: Record<string, unknown> = {};
      try { body = JSON.parse(xhr.responseText); } catch {}
      if (xhr.status >= 200 && xhr.status < 300) resolve(body as unknown as WatermarkItemView);
      else reject(new Error(String(body.error ?? `Upload failed (HTTP ${xhr.status})`)));
    };
    xhr.onerror = () => reject(new Error("Upload failed. Please try again."));
    xhr.send(file);
  });
}

/** Watermark removal tab: multi-file drag-and-drop / URL queue -> sequential Antigravity pass -> tabbed per-item logs & Before/After preview. */
export function WatermarkTab({ notify, go, active }: TabProps) {
  const [account, setAccount] = useState<AntigravityAccountStatus | null>(null);
  const [status, setStatus] = useState<WatermarkStatusView | null>(null);
  const [apiError, setApiError] = useState<string | null>(null);
  const [selectedTabId, setSelectedTabId] = useState<string | null>(null);
  const [allLogs, setAllLogs] = useState<string[]>([]);
  const [modelId, setModelId] = useState("");
  const [effort, setEffort] = useState("");
  const [minutes, setMinutes] = useState<string>("15");
  const [uploadPct, setUploadPct] = useState<number | null>(null);
  const [uploadLabel, setUploadLabel] = useState<string | null>(null);
  const [fetchingUrl, setFetchingUrl] = useState(false);
  const [starting, setStarting] = useState(false);
  const [authBusy, setAuthBusy] = useState(false);
  const [modeBusy, setModeBusy] = useState(false);
  const [previewItem, setPreviewItem] = useState<WatermarkItemView | null>(null);

  const selectedRef = useRef<string | null>(null);
  const logCursor = useRef({ itemId: "", offset: 0 });
  const statusRequest = useRef(0);
  const appliedStatus = useRef(0);

  const selectItem = useCallback((id: string | null) => {
    selectedRef.current = id;
    setSelectedTabId(id);
    if (id !== logCursor.current.itemId) {
      logCursor.current = { itemId: id ?? "", offset: 0 };
      setAllLogs([]);
    }
  }, []);

  const loadAccount = useCallback(async (refresh = false) => {
    try {
      const a = await api<AntigravityAccountStatus>("/api/watermark/account" + (refresh ? "?refresh=1" : ""));
      setAccount(a);
    } catch (e) {
      if (refresh) notify((e as Error).message, "error");
    }
  }, [notify]);

  const loadStatus = useCallback(async (forcedItemId?: string | null) => {
    const request = ++statusRequest.current;
    const selection = selectedRef.current;
    const cursor = logCursor.current;
    const isStale = () => request < appliedStatus.current || selection !== selectedRef.current;
    try {
      const wantedId = forcedItemId !== undefined ? forcedItemId : selection;
      const offset = wantedId && wantedId === cursor.itemId ? cursor.offset : 0;
      const q = new URLSearchParams({
        ...(wantedId ? { item: wantedId } : {}),
        logOffset: String(offset),
      });
      const st = await api<WatermarkStatusView>("/api/watermark/status?" + q);
      if (isStale()) return;
      appliedStatus.current = request;
      if (typeof st?.supported !== "boolean") {
        setApiError("Watermark API is not loaded on the running server. Restart the local Node server (npm start) and reload.");
        return;
      }
      setApiError(null);
      setStatus(st);

      const hasWanted = Boolean(wantedId && st.items.some((x) => x.id === wantedId));
      const resolvedId = hasWanted ? wantedId! : (st.activeItemId ?? st.items[0]?.id ?? null);
      if (resolvedId !== selectedRef.current) {
        selectedRef.current = resolvedId;
        setSelectedTabId(resolvedId);
      }

      if (logCursor.current !== cursor) return;
      if (!st.logsItemId || st.logOffset < offset) {
        // A retry cleared the log. Reload it from the beginning on the next poll.
        logCursor.current = { itemId: "", offset: 0 };
        setAllLogs([]);
      } else if (st.logsItemId !== logCursor.current.itemId || st.logOffset !== logCursor.current.offset) {
        logCursor.current = { itemId: st.logsItemId, offset: st.logNext };
        setAllLogs(st.logs);
      } else if (st.logs.length) {
        logCursor.current = { itemId: st.logsItemId, offset: st.logNext };
        setAllLogs((prev) => [...prev, ...st.logs]);
      }
    } catch (e) {
      if (isStale()) return;
      const msg = (e as Error).message;
      if (msg.includes("404") || msg.toLowerCase().includes("not found")) {
        setApiError("Watermark API is not loaded on the running server. Restart the local Node server (npm start) and reload.");
      }
    }
  }, []);

  useEffect(() => {
    if (!active) return;
    void loadStatus();
    void loadAccount(false);
    const tStatus = setInterval(() => void loadStatus(), 1200);
    const tAcc = setInterval(() => void loadAccount(false), 3000);
    return () => {
      clearInterval(tStatus);
      clearInterval(tAcc);
    };
  }, [active, loadStatus, loadAccount]);

  const handleSelectItem = (id: string) => {
    selectItem(id);
    void loadStatus(id);
  };

  const models = account?.models ?? [];
  useEffect(() => {
    if (!models.length) return;
    setModelId((cur) => (models.some((m) => m.id === cur) ? cur : (defaultAntigravityModel(models)?.id ?? "")));
  }, [models]);

  const selectedModel = useMemo(
    () => models.find((m) => m.id === modelId) ?? defaultAntigravityModel(models),
    [models, modelId],
  );
  const efforts = selectedModel?.efforts ?? [];

  useEffect(() => {
    if (!efforts.length) {
      setEffort("");
      return;
    }
    setEffort((cur) => {
      if (efforts.includes(cur)) return cur;
      if (selectedModel?.defaultEffort && efforts.includes(selectedModel.defaultEffort)) return selectedModel.defaultEffort;
      return efforts.includes("medium") ? "medium" : efforts[0];
    });
  }, [selectedModel?.id, efforts.join(",")]);

  const items = status?.items ?? [];
  const activeItem = items.find((x) => x.id === selectedTabId) ?? items[0] ?? null;
  const running = starting || Boolean(status?.running);
  const pendingItems = items.filter((item) => canStartWatermarkItem(item.status));
  const pendingCount = pendingItems.length;
  const busyAdd = uploadPct !== null || fetchingUrl || Boolean(status?.uploading) || Boolean(status?.fetchingUrl);

  const handleUploadFiles = async (files: File[]) => {
    if (!files.length) return;
    let added = 0;
    let lastId: string | null = null;
    for (let i = 0; i < files.length; i++) {
      const f = files[i];
      setUploadLabel(files.length > 1 ? `Uploading ${i + 1}/${files.length}: ${f.name}` : `Uploading ${f.name}…`);
      setUploadPct(0);
      try {
        const item = await uploadOneFile(f, setUploadPct);
        added += 1;
        lastId = item.id;
      } catch (e) {
        notify(`${f.name}: ${(e as Error).message}`, "error");
      }
    }
    setUploadPct(null);
    setUploadLabel(null);
    if (added > 0) {
      notify(added === 1 ? "Media added to list" : `Added ${added} items to list`);
      if (!selectedRef.current && lastId) selectItem(lastId);
      await loadStatus(selectedRef.current ?? lastId);
    }
  };

  const handleFetchUrl = async (url: string): Promise<boolean> => {
    setFetchingUrl(true);
    try {
      const item = await api<WatermarkItemView>("/api/watermark/url", { json: { url } });
      notify(`Added ${item.media.name} to list`);
      if (!selectedRef.current) selectItem(item.id);
      await loadStatus(selectedRef.current ?? item.id);
      return true;
    } catch (e) {
      notify((e as Error).message, "error");
      return false;
    } finally {
      setFetchingUrl(false);
    }
  };

  const handleRemoveItem = async (id: string) => {
    try {
      await api(`/api/watermark/items/${encodeURIComponent(id)}`, { method: "DELETE" });
      if (previewItem?.id === id) setPreviewItem(null);
      if (selectedRef.current === id) {
        const remaining = items.filter((x) => x.id !== id);
        selectItem(remaining[0]?.id ?? null);
      }
      await loadStatus();
      notify("Item removed");
    } catch (e) {
      notify((e as Error).message, "error");
    }
  };

  const handleReorder = async (ids: string[]) => {
    try {
      const reordered = await api<WatermarkItemView[]>("/api/watermark/reorder", { json: { ids } });
      setStatus((prev) => (prev ? { ...prev, items: reordered } : prev));
    } catch (e) {
      notify((e as Error).message, "error");
    }
  };

  const handleModeChange = async (mode: AntigravityAuthMode) => {
    if (running || modeBusy || authBusy) return;
    setModeBusy(true);
    try {
      const next = await api<AntigravityAccountStatus>("/api/watermark/mode", { json: { mode } });
      setAccount(next);
      notify(mode === "oauth" ? "Switched Antigravity to OAuth" : "Switched Antigravity to API key (.env)");
    } catch (e) {
      notify((e as Error).message, "error");
    } finally {
      setModeBusy(false);
    }
  };

  const handleAuth = async () => {
    if (!account || running || authBusy || modeBusy) return;
    setAuthBusy(true);
    try {
      const next = await api<AntigravityAccountStatus>("/api/watermark/auth", {
        json: { action: account.authenticated ? "sign-out" : "authenticate" },
      });
      setAccount(next);
      if (account.authenticated) notify("Signed out of Antigravity");
    } catch (e) {
      notify((e as Error).message, "error");
    } finally {
      setAuthBusy(false);
    }
  };

  const handleSubmitCode = async (code: string) => {
    if (running || authBusy || modeBusy) return;
    setAuthBusy(true);
    try {
      const next = await api<AntigravityAccountStatus>("/api/watermark/auth", {
        json: { action: "submit-code", code },
      });
      setAccount(next);
      if (next.available) notify("Signed in to Antigravity");
      else if (next.authError) notify(next.authError, "error");
    } catch (e) {
      notify((e as Error).message, "error");
    } finally {
      setAuthBusy(false);
    }
  };

  const handleCancelAuth = async () => {
    if (authBusy) return;
    setAuthBusy(true);
    try {
      const next = await api<AntigravityAccountStatus>("/api/watermark/auth", { json: { action: "cancel" } });
      setAccount(next);
    } catch (e) {
      notify((e as Error).message, "error");
    } finally {
      setAuthBusy(false);
    }
  };

  const handleStart = async (itemId?: string) => {
    if (itemId === undefined ? !canStart : !canRetry) return;
    setStarting(true);
    try {
      const targetId = itemId ?? pendingItems[0]?.id;
      const path = itemId === undefined ? "/api/watermark/start" : `/api/watermark/items/${encodeURIComponent(itemId)}/retry`;
      const min = minutes === "unlimited" ? null : Number(minutes);
      await api(path, {
        json: { model: modelId, effort: effort || null, minutes: min },
      });
      if (targetId) {
        selectItem(targetId);
        logCursor.current = { itemId: targetId, offset: 0 };
        setAllLogs([]);
      }
      await loadStatus(targetId ?? selectedRef.current);
    } catch (e) {
      notify((e as Error).message, "error");
    } finally {
      setStarting(false);
    }
  };

  const handleStop = async (itemId?: string) => {
    try {
      const path = itemId === undefined ? "/api/watermark/stop" : `/api/watermark/items/${encodeURIComponent(itemId)}/stop`;
      await api(path, { method: "POST" });
      await loadStatus();
    } catch (e) {
      notify((e as Error).message, "error");
    }
  };

  const canRetry = Boolean(
    status?.supported &&
    account?.available &&
    modelId &&
    !starting &&
    !busyAdd &&
    !authBusy &&
    !modeBusy &&
    !account.authPending,
  );
  const canStart = canRetry && pendingCount > 0 && !running;

  return (
    <section>
      <header className="bar">
        <h1>Watermark removal</h1>
        <span className="muted">
          Add local videos/images or internet URLs to one queue, process sequentially with an Antigravity model, and preview each result by tab.
        </span>
      </header>

      {apiError && <p className="error" style={{ marginBottom: 16 }}>{apiError}</p>}

      {status && status.supported === false && (
        <p className="error" style={{ marginBottom: 16 }}>
          {status.reason ?? "Watermark removal requires the local Node server (Antigravity CLI + FFmpeg)."}
        </p>
      )}

      <AntigravityBar
        account={account}
        busy={running}
        authBusy={authBusy}
        modeBusy={modeBusy}
        onModeChange={(m) => void handleModeChange(m)}
        onAuth={() => void handleAuth()}
        onSubmitCode={handleSubmitCode}
        onCancelAuth={() => void handleCancelAuth()}
        onRefresh={() => void loadAccount(true)}
        onOpenSettings={() => go("setup")}
        notify={notify}
      />

      <div className="wm-workspace">
        <div className="wm-left-col">
          <section className="panel wm-setup" aria-labelledby="wm-setup-title">
            <h2 id="wm-setup-title" style={{ marginTop: 0 }}>1. Add media &amp; choose model</h2>

            <MediaInput
              disabled={busyAdd || status?.supported === false}
              uploadLabel={uploadLabel}
              uploadPct={uploadPct}
              fetchingUrl={fetchingUrl || Boolean(status?.fetchingUrl)}
              onUploadFiles={(fs) => void handleUploadFiles(fs)}
              onFetchUrl={handleFetchUrl}
            />

            <div className="wm-fields">
              <div>
                <label htmlFor="wm-model">Antigravity model</label>
                <select
                  id="wm-model"
                  value={modelId}
                  disabled={running || !models.length}
                  onChange={(e) => setModelId(e.target.value)}
                >
                  {!models.length ? (
                    <option value="">{account ? "No Antigravity models available" : "Loading Antigravity models…"}</option>
                  ) : (
                    models.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)
                  )}
                </select>
              </div>

              {efforts.length > 0 && (
                <div>
                  <label htmlFor="wm-effort">Reasoning effort</label>
                  <select
                    id="wm-effort"
                    value={effort}
                    disabled={running}
                    onChange={(e) => setEffort(e.target.value)}
                  >
                    {efforts.map((lv) => (
                      <option key={lv} value={lv}>{lv === "xhigh" ? "EXTRA" : lv.toUpperCase()}</option>
                    ))}
                  </select>
                </div>
              )}

              <div>
                <label htmlFor="wm-minutes">Time limit / item</label>
                <select
                  id="wm-minutes"
                  value={minutes}
                  disabled={running}
                  onChange={(e) => setMinutes(e.target.value)}
                >
                  <option value="5">5 minutes</option>
                  <option value="10">10 minutes</option>
                  <option value="15">15 minutes</option>
                  <option value="30">30 minutes</option>
                  <option value="60">60 minutes</option>
                  <option value="unlimited">No limit</option>
                </select>
              </div>
            </div>

            <p className="small muted" style={{ margin: "10px 0 14px" }}>
              Runs sequentially in list order with a single Antigravity pass per item (no separate review step).
            </p>

            <div className="row">
              <button
                type="button"
                className="primary grow"
                disabled={!canStart}
                onClick={() => void handleStart()}
              >
                {running ? (
                  <><span className="spinner" /> <span className="status-label">Processing queue…</span></>
                ) : pendingCount > 1 ? (
                  `Remove watermark (${pendingCount} items) ↗`
                ) : (
                  "Remove watermark ↗"
                )}
              </button>
              {running && (
                <button
                  type="button"
                  className="danger"
                  onClick={() => void handleStop()}
                >
                  Stop queue
                </button>
              )}
            </div>
          </section>

          <MediaQueue
            items={items}
            selectedId={activeItem?.id ?? null}
            onSelect={handleSelectItem}
            onStop={(id) => void handleStop(id)}
            canRetry={canRetry}
            onRetry={(id) => void handleStart(id)}
            onRemove={handleRemoveItem}
            onReorder={handleReorder}
          />
        </div>

        <ActivityPanel
          items={items}
          activeItem={activeItem}
          allLogs={allLogs}
          onSelectItem={handleSelectItem}
          onPreview={(item) => setPreviewItem(item)}
          notify={notify}
        />
      </div>

      {previewItem?.result && (
        <PreviewModal item={previewItem} onClose={() => setPreviewItem(null)} />
      )}
    </section>
  );
}
