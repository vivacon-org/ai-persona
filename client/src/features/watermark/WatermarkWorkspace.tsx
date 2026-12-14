import { canStartWatermarkItem } from "./types";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import { api } from "@/shared/api/api";
import type { TabProps } from "@/shared/types/tab";
import type { WatermarkItemView, WatermarkMode, WatermarkScriptDecision, WatermarkStatusView } from "./types";
import { CUSTOM_WATERMARK_SCRIPTS, findCustomWatermarkScript, watermarkScriptVersions } from "./custom-scripts";
import { AntigravityBar } from "./AntigravityBar";
import { AntigravityFields, WatermarkSetup } from "./WatermarkSetup";
import { MediaQueue } from "./MediaQueue";
import { ActivityPanel } from "./ActivityPanel";
import { PreviewModal } from "./PreviewModal";
import { ManageScriptsModal } from "./ManageScriptsModal";
import { useAntigravity } from "./useAntigravity";

function uploadOneFile(endpoint: string, file: File, onPct: (pct: number) => void): Promise<WatermarkItemView> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", `${endpoint}/upload`);
    xhr.setRequestHeader("X-File-Name", encodeURIComponent(file.name));
    xhr.setRequestHeader("Content-Type", "application/octet-stream");
    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable) onPct(Math.round((event.loaded / event.total) * 100));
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

export function WatermarkWorkspace({ notify, go, active, mode }: TabProps & { mode: WatermarkMode }) {
  const isCustom = mode === "custom";
  const endpoint = isCustom ? "/api/watermark/custom" : "/api/watermark";
  const scriptField = useId();
  const versionField = useId();
  const [scriptId, setScriptId] = useState<string>(CUSTOM_WATERMARK_SCRIPTS[0]?.id ?? "");
  const [selectedVersion, setSelectedVersion] = useState<number | null>(null);
  const [status, setStatus] = useState<WatermarkStatusView | null>(null);
  const [apiError, setApiError] = useState<string | null>(null);
  const [selectedTabId, setSelectedTabId] = useState<string | null>(null);
  const [allLogs, setAllLogs] = useState<string[]>([]);
  const [uploadPct, setUploadPct] = useState<number | null>(null);
  const [uploadLabel, setUploadLabel] = useState<string | null>(null);
  const [fetchingUrl, setFetchingUrl] = useState(false);
  const [starting, setStarting] = useState(false);
  const [previewItem, setPreviewItem] = useState<WatermarkItemView | null>(null);
  const [showManageScripts, setShowManageScripts] = useState(false);
  const [decidingItemId, setDecidingItemId] = useState<string | null>(null);
  const [updatingVersionItemId, setUpdatingVersionItemId] = useState<string | null>(null);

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

  const loadStatus = useCallback(async (forcedItemId?: string | null) => {
    const request = ++statusRequest.current;
    const selection = selectedRef.current;
    const cursor = logCursor.current;
    const isStale = () => request < appliedStatus.current || selection !== selectedRef.current;
    try {
      const wantedId = forcedItemId !== undefined ? forcedItemId : selection;
      const offset = wantedId && wantedId === cursor.itemId ? cursor.offset : 0;
      const query = new URLSearchParams({
        ...(wantedId ? { item: wantedId } : {}),
        logOffset: String(offset),
      });
      const nextStatus = await api<WatermarkStatusView>(`${endpoint}/status?${query}`);
      if (isStale()) return;
      appliedStatus.current = request;
      if (typeof nextStatus?.supported !== "boolean") {
        setApiError("Watermark API is not loaded on the running server. Restart the local Node server (npm start) and reload.");
        return;
      }
      setApiError(null);
      setStatus(nextStatus);

      const hasWanted = Boolean(wantedId && nextStatus.items.some((item) => item.id === wantedId));
      const resolvedId = hasWanted ? wantedId! : (nextStatus.activeItemId ?? nextStatus.items[0]?.id ?? null);
      if (resolvedId !== selectedRef.current) {
        selectedRef.current = resolvedId;
        setSelectedTabId(resolvedId);
      }

      if (logCursor.current !== cursor) return;
      if (!nextStatus.logsItemId || nextStatus.logOffset < offset) {
        // A retry cleared the log. Reload it from the beginning on the next poll.
        logCursor.current = { itemId: "", offset: 0 };
        setAllLogs([]);
      } else if (nextStatus.logsItemId !== logCursor.current.itemId || nextStatus.logOffset !== logCursor.current.offset) {
        logCursor.current = { itemId: nextStatus.logsItemId, offset: nextStatus.logNext };
        setAllLogs(nextStatus.logs);
      } else if (nextStatus.logs.length) {
        logCursor.current = { itemId: nextStatus.logsItemId, offset: nextStatus.logNext };
        setAllLogs((prev) => [...prev, ...nextStatus.logs]);
      }
    } catch (error) {
      if (isStale()) return;
      const message = (error as Error).message;
      if (message.includes("404") || message.toLowerCase().includes("not found")) {
        setApiError("Watermark API is not loaded on the running server. Restart the local Node server (npm start) and reload.");
      }
    }
  }, [endpoint]);

  useEffect(() => {
    if (!active) return;
    void loadStatus();
    const timer = setInterval(() => void loadStatus(), 1200);
    return () => clearInterval(timer);
  }, [active, loadStatus]);

  const handleSelectItem = (id: string) => {
    selectItem(id);
    void loadStatus(id);
  };

  const items = status?.items ?? [];
  const scripts = status?.scripts?.length ? status.scripts : CUSTOM_WATERMARK_SCRIPTS;
  const selectedScript = findCustomWatermarkScript(scriptId, scripts) ?? scripts[0];
  const versions = selectedScript ? watermarkScriptVersions(selectedScript) : [];
  const scriptVersion = versions.find((entry) => entry.version === selectedVersion)?.version ?? versions[0]?.version;
  const activeItem = items.find((item) => item.id === selectedTabId) ?? items[0] ?? null;
  const pausedOtherItem = !isCustom
    ? items.find((item) => item.id !== activeItem?.id && Boolean(item.pendingScriptMatch)) ?? null
    : null;
  const activityScript = isCustom
    ? findCustomWatermarkScript(activeItem?.scriptId ?? selectedScript?.id ?? "", scripts)
    : activeItem?.scriptId
      ? findCustomWatermarkScript(activeItem.scriptId, scripts)
      : undefined;
  const running = starting || Boolean(status?.running);
  const {
    account, models, modelId, setModelId, effort, setEffort, efforts, authBusy, modeBusy,
    loadAccount, handleModeChange, handleAuth, handleSubmitCode, handleCancelAuth,
  } = useAntigravity(active && !isCustom, running, notify);
  const pendingItems = items.filter((item) => canStartWatermarkItem(item.status));
  const pendingCount = pendingItems.length;
  const busyAdd = uploadPct !== null || fetchingUrl || Boolean(status?.uploading) || Boolean(status?.fetchingUrl);

  const handleUploadFiles = async (files: File[]) => {
    if (!files.length) return;
    let added = 0;
    let lastId: string | null = null;
    for (let i = 0; i < files.length; i++) {
      const file = files[i];
      if (!file) continue;
      setUploadLabel(files.length > 1 ? `Uploading ${i + 1}/${files.length}: ${file.name}` : `Uploading ${file.name}…`);
      setUploadPct(0);
      try {
        const item = await uploadOneFile(endpoint, file, setUploadPct);
        added += 1;
        lastId = item.id;
      } catch (error) {
        notify(`${file.name}: ${(error as Error).message}`, "error");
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
      const item = await api<WatermarkItemView>(`${endpoint}/url`, { json: { url } });
      notify(`Added ${item.media.name} to list`);
      if (!selectedRef.current) selectItem(item.id);
      await loadStatus(selectedRef.current ?? item.id);
      return true;
    } catch (error) {
      notify((error as Error).message, "error");
      return false;
    } finally {
      setFetchingUrl(false);
    }
  };

  const handleRemoveItem = async (id: string) => {
    try {
      await api(`${endpoint}/items/${encodeURIComponent(id)}`, { method: "DELETE" });
      if (previewItem?.id === id) setPreviewItem(null);
      if (selectedRef.current === id) {
        const remaining = items.filter((item) => item.id !== id);
        selectItem(remaining[0]?.id ?? null);
      }
      await loadStatus();
      notify("Item removed");
    } catch (error) {
      notify((error as Error).message, "error");
    }
  };

  const handleReorder = async (ids: string[]) => {
    try {
      const reordered = await api<WatermarkItemView[]>(`${endpoint}/reorder`, { json: { ids } });
      setStatus((prev) => (prev ? { ...prev, items: reordered } : prev));
    } catch (error) {
      notify((error as Error).message, "error");
    }
  };

  const handleStart = async (itemId?: string) => {
    if (itemId === undefined ? !canStart : !canRetry) return;
    setStarting(true);
    try {
      const targetId = itemId ?? pendingItems[0]?.id;
      const path = itemId === undefined ? `${endpoint}/start` : `${endpoint}/items/${encodeURIComponent(itemId)}/retry`;
      await api(path, {
        json: isCustom ? { scriptId: selectedScript?.id, scriptVersion } : { model: modelId, effort: effort || null },
      });
      if (targetId) {
        selectItem(targetId);
        logCursor.current = { itemId: targetId, offset: 0 };
        setAllLogs([]);
      }
      await loadStatus(targetId ?? selectedRef.current);
    } catch (error) {
      notify((error as Error).message, "error");
    } finally {
      setStarting(false);
    }
  };

  const handleStop = async (itemId?: string) => {
    try {
      const path = itemId === undefined ? `${endpoint}/stop` : `${endpoint}/items/${encodeURIComponent(itemId)}/stop`;
      await api(path, { method: "POST" });
      await loadStatus();
    } catch (error) {
      notify((error as Error).message, "error");
    }
  };

  const handleScriptDecision = async (itemId: string, decision: WatermarkScriptDecision) => {
    if (decidingItemId) return;
    setDecidingItemId(itemId);
    try {
      await api(`${endpoint}/items/${encodeURIComponent(itemId)}/script-decision`, {
        json: { decision },
      });
      notify(decision === "use-script" ? "Using static watermark script" : "Continuing with AI session");
      await loadStatus(itemId);
    } catch (e) {
      notify((e as Error).message, "error");
    } finally {
      setDecidingItemId(null);
    }
  };

  const handleUpdateVersion = async (itemId: string) => {
    if (updatingVersionItemId) return;
    setUpdatingVersionItemId(itemId);
    try {
      const updated = await api<WatermarkItemView>(`${endpoint}/items/${encodeURIComponent(itemId)}/script-version`, {
        method: "POST",
      });
      const versionUpdate = updated.versionUpdate;
      notify(
        versionUpdate?.version
          ? `Saved ${versionUpdate.scriptName} v${versionUpdate.version}`
          : "Saved new static script version",
      );
      await loadStatus(itemId);
    } catch (e) {
      notify((e as Error).message, "error");
    } finally {
      setUpdatingVersionItemId(null);
    }
  };

  const canRetry = Boolean(
    status?.supported &&
    !starting &&
    !busyAdd &&
    (isCustom ? selectedScript && scriptVersion !== undefined : account?.available && modelId && !authBusy && !modeBusy && !account.authPending),
  );
  const canStart = canRetry && pendingCount > 0 && !running;

  return (
    <div>
      {apiError && <p className="error" style={{ marginBottom: 16 }}>{apiError}</p>}
      {status && !status.supported && (
        <p className="error" style={{ marginBottom: 16 }}>
          {status.reason ?? "Watermark removal requires the local Node server."}
        </p>
      )}
      {!isCustom && (
        <AntigravityBar
          account={account}
          busy={running}
          authBusy={authBusy}
          modeBusy={modeBusy}
          onModeChange={(nextMode) => void handleModeChange(nextMode)}
          onAuth={() => void handleAuth()}
          onSubmitCode={handleSubmitCode}
          onCancelAuth={() => void handleCancelAuth()}
          onRefresh={() => void loadAccount(true)}
          onOpenSettings={() => go("setup")}
          notify={notify}
        />
      )}
      {pausedOtherItem?.pendingScriptMatch && (
        <div className="wm-script-prompt" role="status" aria-live="polite" style={{ marginBottom: 14 }}>
          <div className="row" style={{ gap: 8 }}>
            <b className="ok-text">
              Static script available ({pausedOtherItem.pendingScriptMatch.scriptName}) for {pausedOtherItem.media.name}
            </b>
            <span className="grow" />
            <button type="button" onClick={() => handleSelectItem(pausedOtherItem.id)}>
              View item
            </button>
            <button
              type="button"
              className="wm-btn-ok"
              disabled={decidingItemId === pausedOtherItem.id}
              onClick={() => void handleScriptDecision(pausedOtherItem.id, "use-script")}
            >
              Yes, use static script
            </button>
            <button
              type="button"
              disabled={decidingItemId === pausedOtherItem.id}
              onClick={() => void handleScriptDecision(pausedOtherItem.id, "continue-ai")}
            >
              No, continue AI
            </button>
          </div>
        </div>
      )}
      <div className="wm-workspace">
        <div className="wm-left-col">
          <WatermarkSetup
            media={{
              disabled: busyAdd || status?.supported === false,
              uploadLabel,
              uploadPct,
              fetchingUrl: fetchingUrl || Boolean(status?.fetchingUrl),
              onUploadFiles: (files) => void handleUploadFiles(files),
              onFetchUrl: handleFetchUrl,
            }}
            processorFields={isCustom ? (
              <div className="wm-script-row">
                <div className="wm-script-type">
                  <label htmlFor={scriptField}>Watermark type</label>
                  <select id={scriptField} value={selectedScript?.id ?? ""} disabled={running} onChange={(event) => {
                    setScriptId(event.target.value);
                    setSelectedVersion(null);
                  }}>
                    {scripts.map((script) => <option key={script.id} value={script.id}>{script.name}</option>)}
                  </select>
                </div>
                <div>
                  <label htmlFor={versionField}>Version</label>
                  <select id={versionField} value={scriptVersion ?? ""} disabled={running || !versions.length}
                    onChange={(event) => setSelectedVersion(Number(event.target.value))}>
                    {versions.map(({ version }, index) => <option key={version} value={version}>v{version}{index === 0 ? " (latest)" : ""}</option>)}
                  </select>
                </div>
                <button type="button" onClick={() => setShowManageScripts(true)}>Manage</button>
              </div>
            ) : (
              <AntigravityFields
                models={models} modelId={modelId} onModelChange={setModelId}
                efforts={efforts} effort={effort} onEffortChange={setEffort} running={running} loaded={Boolean(account)}
              />
            )}
            running={running}
            canStart={canStart}
            pendingCount={pendingCount}
            onStart={() => void handleStart()}
            onStop={() => void handleStop()}
          />

          <MediaQueue
            endpoint={endpoint}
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
          endpoint={endpoint}
          {...(activityScript ? { customScript: activityScript } : {})}
          items={items}
          activeItem={activeItem}
          allLogs={allLogs}
          onSelectItem={handleSelectItem}
          onPreview={(item) => setPreviewItem(item)}
          {...(!isCustom ? { onScriptDecision: handleScriptDecision } : {})}
          decidingItemId={decidingItemId}
          {...(!isCustom ? { onUpdateVersion: handleUpdateVersion } : {})}
          updatingVersionItemId={updatingVersionItemId}
          notify={notify}
        />
      </div>

      {active && previewItem?.result && (
        <PreviewModal endpoint={endpoint} item={previewItem} onClose={() => setPreviewItem(null)} />
      )}

      {active && isCustom && showManageScripts && (
        <ManageScriptsModal
          endpoint={endpoint}
          initialScripts={scripts}
          onScriptsUpdated={(nextScripts, renamedName) => {
            setStatus((prev) => (prev ? { ...prev, scripts: nextScripts } : prev));
            if (renamedName) notify(`Renamed watermark type to ${renamedName}`);
            void loadStatus();
          }}
          onClose={() => setShowManageScripts(false)}
        />
      )}
    </div>
  );
}
