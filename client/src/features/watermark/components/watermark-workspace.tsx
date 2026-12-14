import { I18N_KEYS, tr, translateExternalText } from "@/shared/i18n";
import { uploadOneFile } from "../api/upload-file";
import type { State, TabProps } from "@/shared/types";
import { canStartWatermarkItem } from "../types";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import { api } from "@/shared/api";
import type {
  WatermarkItemView,
  WatermarkMode,
  WatermarkScriptDecision,
  WatermarkStatusView,
  AntigravityAccountStatus,
  AntigravityModel,
  AntigravityAuthMode,
  WatermarkVersionUpdateInfo,
} from "../types";
import {
  CUSTOM_WATERMARK_SCRIPTS,
  findCustomWatermarkScript,
  watermarkScriptVersions,
  type CustomWatermarkScript,
} from "../utils/custom-scripts";
import { AntigravityBar } from "./antigravity-bar";
import { AntigravityFields } from "./antigravity-fields";
import { WatermarkSetup } from "./watermark-setup";
import { MediaQueue } from "./media-queue";
import { ActivityPanel } from "./activity-panel";
import { PreviewModal } from "./preview-modal";
import { ManageScriptsModal } from "./manage-scripts-modal";
import { useAntigravity } from "../hooks/use-antigravity";

export function WatermarkWorkspace({ notify, go, active, mode }: TabProps & { mode: WatermarkMode }) {
  const isCustom: boolean = mode === "custom";
  const endpoint: "/api/watermark/custom" | "/api/watermark" = isCustom ? "/api/watermark/custom" : "/api/watermark";
  const scriptField: string = useId();
  const versionField: string = useId();
  const [scriptId, setScriptId]: State<string> = useState<string>(CUSTOM_WATERMARK_SCRIPTS[0]?.id ?? "");
  const [selectedVersion, setSelectedVersion]: State<number | null> = useState<number | null>(null);
  const [status, setStatus]: State<WatermarkStatusView | null> = useState<WatermarkStatusView | null>(null);
  const [apiError, setApiError]: State<string | null> = useState<string | null>(null);
  const [selectedTabId, setSelectedTabId]: State<string | null> = useState<string | null>(null);
  const [allLogs, setAllLogs]: State<string[]> = useState<string[]>([]);
  const [uploadPct, setUploadPct]: State<number | null> = useState<number | null>(null);
  const [uploadLabel, setUploadLabel]: State<string | null> = useState<string | null>(null);
  const [fetchingUrl, setFetchingUrl]: State<boolean> = useState(false);
  const [starting, setStarting]: State<boolean> = useState(false);
  const [previewItem, setPreviewItem]: State<WatermarkItemView | null> = useState<WatermarkItemView | null>(null);
  const [showManageScripts, setShowManageScripts]: State<boolean> = useState(false);
  const [decidingItemId, setDecidingItemId]: State<string | null> = useState<string | null>(null);
  const [updatingVersionItemId, setUpdatingVersionItemId]: State<string | null> = useState<string | null>(null);

  const selectedRef: import("react").RefObject<string | null> = useRef<string | null>(null);
  const logCursor: import("react").RefObject<{ itemId: string; offset: number }> = useRef({ itemId: "", offset: 0 });
  const statusRequest: import("react").RefObject<number> = useRef(0);
  const appliedStatus: import("react").RefObject<number> = useRef(0);

  const selectItem: (id: string | null) => void = useCallback((id: string | null) => {
    selectedRef.current = id;
    setSelectedTabId(id);
    if (id !== logCursor.current.itemId) {
      logCursor.current = { itemId: id ?? "", offset: 0 };
      setAllLogs([]);
    }
  }, []);

  const loadStatus: (forcedItemId?: string | null) => Promise<void> = useCallback(
    async (forcedItemId?: string | null) => {
      const request: number = ++statusRequest.current;
      const selection: string | null = selectedRef.current;
      const cursor: { itemId: string; offset: number } = logCursor.current;
      const isStale: () => boolean = () => request < appliedStatus.current || selection !== selectedRef.current;
      try {
        const wantedId: string | null = forcedItemId !== undefined ? forcedItemId : selection;
        const offset: number = wantedId && wantedId === cursor.itemId ? cursor.offset : 0;
        const query: URLSearchParams = new URLSearchParams({
          ...(wantedId ? { item: wantedId } : {}),
          logOffset: String(offset),
        });
        const nextStatus: WatermarkStatusView = await api<WatermarkStatusView>(`${endpoint}/status?${query}`);
        if (isStale()) return;
        appliedStatus.current = request;
        if (typeof nextStatus?.supported !== "boolean") {
          setApiError(tr(I18N_KEYS.WATERMARK_API_NOT_LOADED));
          return;
        }
        setApiError(null);
        setStatus(nextStatus);

        const hasWanted: boolean = Boolean(wantedId && nextStatus.items.some((item) => item.id === wantedId));
        const resolvedId: string | null = hasWanted
          ? wantedId!
          : (nextStatus.activeItemId ?? nextStatus.items[0]?.id ?? null);
        if (resolvedId !== selectedRef.current) {
          selectedRef.current = resolvedId;
          setSelectedTabId(resolvedId);
        }

        if (logCursor.current !== cursor) return;
        if (!nextStatus.logsItemId || nextStatus.logOffset < offset) {
          // A retry cleared the log. Reload it from the beginning on the next poll.
          logCursor.current = { itemId: "", offset: 0 };
          setAllLogs([]);
        } else if (
          nextStatus.logsItemId !== logCursor.current.itemId ||
          nextStatus.logOffset !== logCursor.current.offset
        ) {
          logCursor.current = { itemId: nextStatus.logsItemId, offset: nextStatus.logNext };
          setAllLogs(nextStatus.logs);
        } else if (nextStatus.logs.length) {
          logCursor.current = { itemId: nextStatus.logsItemId, offset: nextStatus.logNext };
          setAllLogs((prev) => [...prev, ...nextStatus.logs]);
        }
      } catch (error) {
        if (isStale()) return;
        const message: string = (error as Error).message;
        if (message.includes("404") || message.toLowerCase().includes("not found")) {
          setApiError(tr(I18N_KEYS.WATERMARK_API_NOT_LOADED));
        }
      }
    },
    [endpoint],
  );

  useEffect(() => {
    if (!active) return;
    void loadStatus();
    const timer: number = window.setInterval(() => void loadStatus(), 1200);
    return () => clearInterval(timer);
  }, [active, loadStatus]);

  const handleSelectItem: (id: string) => void = (id: string) => {
    selectItem(id);
    void loadStatus(id);
  };

  const items: WatermarkItemView[] = status?.items ?? [];
  const scripts: readonly CustomWatermarkScript[] = status?.scripts?.length ? status.scripts : CUSTOM_WATERMARK_SCRIPTS;
  const selectedScript: CustomWatermarkScript | undefined = findCustomWatermarkScript(scriptId, scripts) ?? scripts[0];
  const versions: readonly { version: number; scriptFile: string }[] = selectedScript
    ? watermarkScriptVersions(selectedScript)
    : [];
  const scriptVersion: number | undefined =
    versions.find((entry) => entry.version === selectedVersion)?.version ?? versions[0]?.version;
  const activeItem: WatermarkItemView | null = items.find((item) => item.id === selectedTabId) ?? items[0] ?? null;
  const pausedOtherItem: WatermarkItemView | null = !isCustom
    ? (items.find((item) => item.id !== activeItem?.id && Boolean(item.pendingScriptMatch)) ?? null)
    : null;
  const activityScript: CustomWatermarkScript | undefined = isCustom
    ? findCustomWatermarkScript(activeItem?.scriptId ?? selectedScript?.id ?? "", scripts)
    : activeItem?.scriptId
      ? findCustomWatermarkScript(activeItem.scriptId, scripts)
      : undefined;
  const running: boolean = starting || Boolean(status?.running);
  const {
    account,
    models,
    modelId,
    setModelId,
    effort,
    setEffort,
    efforts,
    authBusy,
    modeBusy,
    loadAccount,
    handleModeChange,
    handleAuth,
    handleSubmitCode,
    handleCancelAuth,
  }: {
    account: AntigravityAccountStatus | null;
    models: AntigravityModel[];
    modelId: string;
    setModelId: import("react").Dispatch<import("react").SetStateAction<string>>;
    effort: string;
    setEffort: import("react").Dispatch<import("react").SetStateAction<string>>;
    efforts: string[];
    authBusy: boolean;
    modeBusy: boolean;
    loadAccount: (refresh?: boolean) => Promise<void>;
    handleModeChange: (mode: AntigravityAuthMode) => Promise<void>;
    handleAuth: () => Promise<void>;
    handleSubmitCode: (code: string) => Promise<void>;
    handleCancelAuth: () => Promise<void>;
  } = useAntigravity(active && !isCustom, running, notify);
  const pendingItems: WatermarkItemView[] = items.filter((item) => canStartWatermarkItem(item.status));
  const pendingCount: number = pendingItems.length;
  const busyAdd: boolean =
    uploadPct !== null || fetchingUrl || Boolean(status?.uploading) || Boolean(status?.fetchingUrl);

  const handleUploadFiles: (files: File[]) => Promise<void> = async (files: File[]) => {
    if (!files.length) return;
    let added: number = 0;
    let lastId: string | null = null;
    for (let i: number = 0; i < files.length; i++) {
      const file: File | undefined = files[i];
      if (!file) continue;
      setUploadLabel(
        files.length > 1
          ? tr(I18N_KEYS.UPLOADING_VALUE1_VALUE2_VALUE3, {
              value1: i + 1,
              value2: files.length,
              value3: file.name,
            })
          : tr(I18N_KEYS.UPLOADING_VALUE1, { value1: file.name }),
      );
      setUploadPct(0);
      try {
        const item: WatermarkItemView = await uploadOneFile(endpoint, file, setUploadPct);
        added += 1;
        lastId = item.id;
      } catch (error) {
        notify(`${file.name}: ${(error as Error).message}`, "error");
      }
    }
    setUploadPct(null);
    setUploadLabel(null);
    if (added > 0) {
      notify(added === 1 ? tr(I18N_KEYS.MEDIA_ADDED_TO_LIST) : tr(I18N_KEYS.ADDED_ITEMS_LIST, { value1: added }));
      if (!selectedRef.current && lastId) selectItem(lastId);
      await loadStatus(selectedRef.current ?? lastId);
    }
  };

  const handleFetchUrl: (url: string) => Promise<boolean> = async (url: string): Promise<boolean> => {
    setFetchingUrl(true);
    try {
      const item: WatermarkItemView = await api<WatermarkItemView>(`${endpoint}/url`, { json: { url } });
      notify(tr(I18N_KEYS.ADDED_VALUE1_TO_LIST, { value1: item.media.name }));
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

  const handleRemoveItem: (id: string) => Promise<void> = async (id: string) => {
    try {
      await api(`${endpoint}/items/${encodeURIComponent(id)}`, { method: "DELETE" });
      if (previewItem?.id === id) setPreviewItem(null);
      if (selectedRef.current === id) {
        const remaining: WatermarkItemView[] = items.filter((item) => item.id !== id);
        selectItem(remaining[0]?.id ?? null);
      }
      await loadStatus();
      notify(tr(I18N_KEYS.ITEM_REMOVED));
    } catch (error) {
      notify((error as Error).message, "error");
    }
  };

  const handleReorder: (ids: string[]) => Promise<void> = async (ids: string[]) => {
    try {
      const reordered: WatermarkItemView[] = await api<WatermarkItemView[]>(`${endpoint}/reorder`, { json: { ids } });
      setStatus((prev) => (prev ? { ...prev, items: reordered } : prev));
    } catch (error) {
      notify((error as Error).message, "error");
    }
  };

  const handleStart: (itemId?: string) => Promise<void> = async (itemId?: string) => {
    if (itemId === undefined ? !canStart : !canRetry) return;
    setStarting(true);
    try {
      const targetId: string | undefined = itemId ?? pendingItems[0]?.id;
      const path: string =
        itemId === undefined ? `${endpoint}/start` : `${endpoint}/items/${encodeURIComponent(itemId)}/retry`;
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

  const handleStop: (itemId?: string) => Promise<void> = async (itemId?: string) => {
    try {
      const path: string =
        itemId === undefined ? `${endpoint}/stop` : `${endpoint}/items/${encodeURIComponent(itemId)}/stop`;
      await api(path, { method: "POST" });
      await loadStatus();
    } catch (error) {
      notify((error as Error).message, "error");
    }
  };

  const handleScriptDecision: (itemId: string, decision: WatermarkScriptDecision) => Promise<void> = async (
    itemId: string,
    decision: WatermarkScriptDecision,
  ) => {
    if (decidingItemId) return;
    setDecidingItemId(itemId);
    try {
      await api(`${endpoint}/items/${encodeURIComponent(itemId)}/script-decision`, {
        json: { decision },
      });
      notify(
        decision === "use-script"
          ? tr(I18N_KEYS.USING_STATIC_WATERMARK_SCRIPT)
          : tr(I18N_KEYS.CONTINUING_WITH_AI_SESSION),
      );
      await loadStatus(itemId);
    } catch (e) {
      notify((e as Error).message, "error");
    } finally {
      setDecidingItemId(null);
    }
  };

  const handleUpdateVersion: (itemId: string) => Promise<void> = async (itemId: string) => {
    if (updatingVersionItemId) return;
    setUpdatingVersionItemId(itemId);
    try {
      const updated: WatermarkItemView = await api<WatermarkItemView>(
        `${endpoint}/items/${encodeURIComponent(itemId)}/script-version`,
        {
          method: "POST",
        },
      );
      const versionUpdate: WatermarkVersionUpdateInfo | null | undefined = updated.versionUpdate;
      notify(
        versionUpdate?.version
          ? tr(I18N_KEYS.SAVED_VALUE1_V_VALUE2, { value1: versionUpdate.scriptName, value2: versionUpdate.version })
          : tr(I18N_KEYS.SAVED_NEW_STATIC_SCRIPT),
      );
      await loadStatus(itemId);
    } catch (e) {
      notify((e as Error).message, "error");
    } finally {
      setUpdatingVersionItemId(null);
    }
  };

  const canRetry: boolean = Boolean(
    status?.supported &&
    !starting &&
    !busyAdd &&
    (isCustom
      ? selectedScript && scriptVersion !== undefined
      : account?.available && modelId && !authBusy && !modeBusy && !account.authPending),
  );
  const canStart: boolean = canRetry && pendingCount > 0 && !running;

  return (
    <div>
      {apiError && (
        <p className="error" style={{ marginBottom: 16 }}>
          {translateExternalText(apiError)}
        </p>
      )}
      {status && !status.supported && (
        <p className="error" style={{ marginBottom: 16 }}>
          {status.reason == null
            ? tr(I18N_KEYS.WATERMARK_REMOVAL_REQUIRES_LOCAL)
            : translateExternalText(status.reason)}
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
              {tr(I18N_KEYS.STATIC_SCRIPT_AVAILABLE_PARENTHESIS)}
              {pausedOtherItem.pendingScriptMatch.scriptName}
              {tr(I18N_KEYS.FOR_AFTER_PARENTHESIS)} {pausedOtherItem.media.name}
            </b>
            <span className="grow" />
            <button type="button" onClick={() => handleSelectItem(pausedOtherItem.id)}>
              {tr(I18N_KEYS.VIEW_ITEM)}
            </button>
            <button
              type="button"
              className="wm-btn-ok"
              disabled={decidingItemId === pausedOtherItem.id}
              onClick={() => void handleScriptDecision(pausedOtherItem.id, "use-script")}
            >
              {tr(I18N_KEYS.YES_USE_STATIC_SCRIPT)}
            </button>
            <button
              type="button"
              disabled={decidingItemId === pausedOtherItem.id}
              onClick={() => void handleScriptDecision(pausedOtherItem.id, "continue-ai")}
            >
              {tr(I18N_KEYS.NO_CONTINUE_AI)}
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
            processorFields={
              isCustom ? (
                <div className="wm-script-row">
                  <div className="wm-script-type">
                    <label htmlFor={scriptField}>{tr(I18N_KEYS.WATERMARK_TYPE)}</label>
                    <select
                      id={scriptField}
                      value={selectedScript?.id ?? ""}
                      disabled={running}
                      onChange={(event) => {
                        setScriptId(event.target.value);
                        setSelectedVersion(null);
                      }}
                    >
                      {scripts.map((script) => (
                        <option key={script.id} value={script.id}>
                          {script.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label htmlFor={versionField}>{tr(I18N_KEYS.VERSION)}</label>
                    <select
                      id={versionField}
                      value={scriptVersion ?? ""}
                      disabled={running || !versions.length}
                      onChange={(event) => setSelectedVersion(Number(event.target.value))}
                    >
                      {versions.map(({ version }, index) => (
                        <option key={version} value={version}>
                          v{version}
                          {index === 0 ? " " + tr(I18N_KEYS.LATEST) : ""}
                        </option>
                      ))}
                    </select>
                  </div>
                  <button type="button" onClick={() => setShowManageScripts(true)}>
                    {tr(I18N_KEYS.MANAGE)}
                  </button>
                </div>
              ) : (
                <AntigravityFields
                  models={models}
                  modelId={modelId}
                  onModelChange={setModelId}
                  efforts={efforts}
                  effort={effort}
                  onEffortChange={setEffort}
                  running={running}
                  loaded={Boolean(account)}
                />
              )
            }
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
            if (renamedName) notify(tr(I18N_KEYS.RENAMED_WATERMARK_TYPE, { value1: renamedName }));
            void loadStatus();
          }}
          onClose={() => setShowManageScripts(false)}
        />
      )}
    </div>
  );
}
