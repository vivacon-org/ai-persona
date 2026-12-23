import type { LocalWatermarkRunnerOptions } from "./model/local-watermark-runner-options";
import { canStartWatermarkItem, WatermarkItemStatus } from "@/modules/watermark/domain/types";
import { spawnSync, type SpawnSyncReturns } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  openSync,
  readdirSync,
  closeSync,
  readFileSync,
  readSync,
  renameSync,
  statSync,
  writeFileSync,
  type Stats,
} from "node:fs";
import { extname, join, resolve } from "node:path";
import { DomainError } from "@/modules/shared/domain/valueobject/domain-error";
import { quietLog, type Log } from "@/modules/shared/domain/port/logger";
import type {
  WatermarkEngineStatus,
  WatermarkHistoryPage,
  WatermarkItemView,
  WatermarkMediaInfo,
  WatermarkMediaKind,
  WatermarkMediaSlice,
  WatermarkMode,
  WatermarkRunOptions,
  WatermarkRunner,
  WatermarkScriptDecision,
  WatermarkStatusView,
} from "@/modules/watermark/domain/types";
import { CUSTOM_WATERMARK_STEP_PREFIX, type CustomWatermarkScript } from "@/modules/watermark/domain/custom-scripts";
import {
  DEFAULT_REPO_ROOT,
  getCustomWatermarkScript,
  listCustomWatermarkScripts,
  addWatermarkScriptVersion,
  renameRegisteredWatermarkScript,
} from "./custom-scripts-node";
import * as customRunner from "./custom-runner-node";
import * as exportScript from "./export-script-node";
import type { WatermarkAttempt } from "@/modules/watermark/domain/valueobject/watermark-attempt";
import type { WatermarkStoredItem } from "@/modules/watermark/domain/valueobject/watermark-stored-item";
import { classifyWatermarkMedia, WATERMARK_MIME } from "@/modules/watermark/domain/service";
import { randomId, safeRm, sanitizeLogLine, whichBin } from "./bin";
import { runGeminiApiRemoval } from "./gemini-removal";
import type { GeminiRemovalResult } from "./model/gemini-removal-result";
import type { ProbeMeta } from "./model/probe-meta";
import type { QueueEntry } from "./model/queue-entry";
import type { WatermarkHistoryRepo } from "@/modules/watermark/domain/port/watermark-history-repo";
import type { WatermarkClassificationMatch } from "./model/watermark-classification-match";
import type { AutoExportScriptResult } from "./model/auto-export-script-result";
import type { PreparedWatermarkScript } from "./model/prepared-watermark-script";
import { errorMessage } from "@/modules/shared/domain/util/error-message";

/** Gemini models offered for General watermark removal (the first is the default). */
const GEMINI_MODELS: WatermarkEngineStatus["models"] = [
  { id: "gemini-3.5-flash", name: "Gemini 3.5 Flash", default: true },
  { id: "gemini-3.5-flash-lite", name: "Gemini 3.5 Flash Lite", default: false },
  { id: "gemini-3.8-flash", name: "Gemini 3.8 Flash", default: false },
];
const LOG_PAGE_SIZE = 1000;
const HISTORY_PAGE_SIZE = 30;
const INTERRUPTED = "The server stopped during this attempt.";
/** How often a running attempt is saved, so a crash loses only the last lines of its log. */
const SAVE_EVERY_MS = 5_000;
/** Files of items that are on no list (from before the list was saved, or after a crash) are deleted once this old. */
const ORPHAN_MAX_AGE_MS: number = 7 * 86_400_000;
const ITEM_FOLDER: RegExp = /^[0-9a-f]{10}$/;

function probeMedia(filePath: string): ProbeMeta {
  const ffprobe: string | null = whichBin("ffprobe");
  if (!ffprobe) return { width: null, height: null, durationSec: null };
  const result: SpawnSyncReturns<string> = spawnSync(
    ffprobe,
    [
      "-v",
      "error",
      "-select_streams",
      "v:0",
      "-show_entries",
      "stream=width,height,duration:format=duration",
      "-of",
      "json",
      filePath,
    ],
    { encoding: "utf8", timeout: 15_000, windowsHide: true },
  );
  if (result.status !== 0 || !result.stdout)
    throw new DomainError("Could not read video or image metadata with ffprobe.", "invalid");
  const data: {
    streams?: Array<{ width?: number; height?: number; duration?: string }>;
    format?: { duration?: string };
  } = JSON.parse(result.stdout) as {
    streams?: Array<{ width?: number; height?: number; duration?: string }>;
    format?: { duration?: string };
  };
  const stream: { width?: number; height?: number; duration?: string } | undefined = data.streams?.[0];
  if (!stream || !stream.width || !stream.height)
    throw new DomainError("This file does not contain a valid video or image stream.", "invalid");
  const rawDuration: string | undefined = stream.duration ?? data.format?.duration;
  const parsedDuration: number | null =
    rawDuration && Number.isFinite(Number(rawDuration)) && Number(rawDuration) > 0 ? Number(rawDuration) : null;
  return { width: Number(stream.width), height: Number(stream.height), durationSec: parsedDuration };
}

function buildThumbnail(
  sourcePath: string,
  kind: WatermarkMediaKind,
  outPath: string,
  durationSec: number | null,
): string | null {
  const ffmpeg: string | null = whichBin("ffmpeg");
  if (!ffmpeg) return kind === "image" ? sourcePath : null;
  if (kind === "video") {
    const seek: "0" | "0.5" = durationSec && durationSec > 1.2 ? "0.5" : "0";
    const result: SpawnSyncReturns<string> = spawnSync(
      ffmpeg,
      [
        "-nostdin",
        "-v",
        "error",
        "-y",
        "-ss",
        seek,
        "-i",
        sourcePath,
        "-frames:v",
        "1",
        "-vf",
        "scale=240:-2:force_original_aspect_ratio=decrease",
        "-q:v",
        "5",
        outPath,
      ],
      { encoding: "utf8", timeout: 20_000, windowsHide: true },
    );
    if (result.status === 0 && existsSync(outPath) && statSync(outPath).size > 0) return outPath;
    // Fallback to very first frame
    const fallbackResult: SpawnSyncReturns<string> = spawnSync(
      ffmpeg,
      [
        "-nostdin",
        "-v",
        "error",
        "-y",
        "-i",
        sourcePath,
        "-frames:v",
        "1",
        "-vf",
        "scale=240:-2:force_original_aspect_ratio=decrease",
        "-q:v",
        "5",
        outPath,
      ],
      { encoding: "utf8", timeout: 20_000, windowsHide: true },
    );
    if (fallbackResult.status === 0 && existsSync(outPath) && statSync(outPath).size > 0) return outPath;
    return null;
  }
  const result: SpawnSyncReturns<string> = spawnSync(
    ffmpeg,
    [
      "-nostdin",
      "-v",
      "error",
      "-y",
      "-i",
      sourcePath,
      "-vf",
      "scale=240:-2:force_original_aspect_ratio=decrease",
      "-q:v",
      "5",
      outPath,
    ],
    { encoding: "utf8", timeout: 15_000, windowsHide: true },
  );
  if (result.status === 0 && existsSync(outPath) && statSync(outPath).size > 0) return outPath;
  return sourcePath;
}

/** An item that was never started. */
function newEntry(id: string, folder: string, sourcePath: string, media: WatermarkMediaInfo): QueueEntry {
  return {
    id,
    attemptId: null,
    folder,
    sourcePath,
    thumbPath: null,
    outputPath: null,
    media,
    status: WatermarkItemStatus.READY,
    model: null,
    scriptId: null,
    scriptVersion: null,
    started: null,
    finished: null,
    phase: "Ready",
    progress: null,
    cancel: false,
    error: null,
    logs: [],
    result: null,
    abort: null,
    pendingScriptMatch: null,
    pendingDecisionResolver: null,
    exportedScript: null,
    versionUpdate: null,
    versionCandidate: null,
  };
}

/** Local Node runner: manages a combined multi-file upload queue, thumbnails, Gemini removal, and per-item previews. */
export class LocalWatermarkRunner implements WatermarkRunner {
  private readonly rootDir: string;
  private readonly uploadsDir: string;
  private readonly outputsDir: string;
  private readonly workDir: string;

  private items: QueueEntry[] = [];
  private batchRunning: boolean = false;
  private batchCancel: boolean = false;
  private activeItemId: string | null = null;
  private uploadingCount: number = 0;
  private restored: Promise<void> | null = null;

  constructor(
    dataDir: string,
    private apiKey: string,
    private mode: WatermarkMode = "general",
    private log: Log = quietLog,
    private options: LocalWatermarkRunnerOptions = {},
  ) {
    this.rootDir = mode === "custom" ? join(dataDir, "watermark", "custom") : join(dataDir, "watermark");
    this.uploadsDir = join(this.rootDir, "uploads");
    this.outputsDir = join(this.rootDir, "outputs");
    this.workDir = join(this.rootDir, "work");
    mkdirSync(this.uploadsDir, { recursive: true });
    mkdirSync(this.outputsDir, { recursive: true });
    mkdirSync(this.workDir, { recursive: true });
  }

  /** A key or log changed: the list and a running batch go on. */
  connect(apiKey: string, log: Log): void {
    this.apiKey = apiKey;
    this.log = log;
  }

  /** Loads the saved list once, before the first use. Tried again next time when the database failed. */
  private async ready(): Promise<void> {
    if (!this.options.historyRepo) return;
    this.restored ??= this.restore(this.options.historyRepo).catch((error: unknown) => {
      this.restored = null;
      throw error;
    });
    await this.restored;
  }

  private async restore(historyRepo: WatermarkHistoryRepo): Promise<void> {
    await historyRepo.endInterrupted(this.mode, INTERRUPTED);
    this.items = (await historyRepo.list(this.mode)).map((stored) => this.restoredEntry(stored));
    this.deleteOrphans();
  }

  private restoredEntry({ id, media, attempt }: WatermarkStoredItem): QueueEntry {
    const folder: string = join(this.uploadsDir, id);
    const sourcePath: string = join(folder, media.name);
    const thumbPath: string = join(folder, "thumb.jpg");
    const outputPath: string | null = attempt?.result ? join(this.outputsDir, id, attempt.result.name) : null;
    return {
      ...newEntry(id, folder, sourcePath, media),
      thumbPath: existsSync(thumbPath) ? thumbPath : media.kind === "image" ? sourcePath : null,
      ...(attempt && {
        attemptId: attempt.id,
        status: attempt.status as WatermarkItemStatus,
        model: attempt.model,
        scriptId: attempt.scriptId,
        scriptVersion: attempt.scriptVersion,
        started: attempt.started,
        finished: attempt.finished,
        phase: attempt.phase,
        progress: attempt.result ? 100 : null,
        error: attempt.error,
        logs: attempt.logs,
        result: outputPath && existsSync(outputPath) ? attempt.result : null,
        outputPath,
        exportedScript: attempt.exportedScript,
        versionUpdate: attempt.versionUpdate,
        versionCandidate: attempt.versionCandidate,
      }),
    };
  }

  private deleteOrphans(): void {
    const listed: Set<string> = new Set(this.items.map(({ id }) => id));
    for (const dir of [this.uploadsDir, this.outputsDir, this.workDir])
      for (const name of readdirSync(dir)) {
        const path: string = join(dir, name);
        if (!ITEM_FOLDER.test(name) || listed.has(name)) continue;
        if (Date.now() - statSync(path).mtimeMs > ORPHAN_MAX_AGE_MS) safeRm(path);
      }
  }

  /** Saves the entry's attempt. A database error is logged, never a reason to lose the job itself. */
  private async saveAttempt(entry: QueueEntry): Promise<void> {
    if (!this.options.historyRepo || !entry.attemptId || entry.started === null) return;
    const attempt: WatermarkAttempt = {
      id: entry.attemptId,
      itemId: entry.id,
      status: entry.status,
      model: entry.model,
      scriptId: entry.scriptId,
      scriptVersion: entry.scriptVersion,
      started: entry.started,
      finished: entry.finished,
      phase: entry.phase,
      error: entry.error,
      result: entry.result,
      exportedScript: entry.exportedScript,
      versionUpdate: entry.versionUpdate,
      versionCandidate: entry.versionCandidate,
      logs: entry.logs,
    };
    try {
      await this.options.historyRepo.saveAttempt(this.mode, attempt, Date.now());
    } catch (error) {
      this.log.error(`Watermark attempt not saved: ${errorMessage(error)}`, { itemId: entry.id });
    }
  }

  async history(afterId: string | null): Promise<WatermarkHistoryPage> {
    await this.ready();
    return (
      (await this.options.historyRepo?.history(this.mode, afterId, HISTORY_PAGE_SIZE)) ?? { attempts: [], next: null }
    );
  }

  async attemptLogs(attemptId: string): Promise<string[] | null> {
    const running: QueueEntry | undefined = this.items.find((item) => item.attemptId === attemptId);
    return running ? running.logs : ((await this.options.historyRepo?.logs(this.mode, attemptId)) ?? null);
  }

  async prune(before: number): Promise<void> {
    await this.options.historyRepo?.prune(this.mode, before);
  }

  private get repoRoot(): string {
    return this.options.repoRoot ?? DEFAULT_REPO_ROOT;
  }

  async listScripts(): Promise<CustomWatermarkScript[]> {
    return listCustomWatermarkScripts(this.repoRoot);
  }

  async renameScript(scriptId: string, name: string): Promise<CustomWatermarkScript> {
    try {
      return renameRegisteredWatermarkScript(scriptId, name, this.repoRoot);
    } catch (err) {
      const msg: string = errorMessage(err);
      if (/not found/i.test(msg)) throw new DomainError(msg, "not_found");
      if (/already exists/i.test(msg)) throw new DomainError(msg, "conflict");
      throw new DomainError(msg, "invalid");
    }
  }

  async resolveScriptDecision(itemId: string, decision: WatermarkScriptDecision): Promise<WatermarkItemView> {
    await this.ready();
    const entry: QueueEntry | undefined = this.items.find((x) => x.id === itemId);
    if (!entry) throw new DomainError("Media item not found.", "not_found");
    if (!entry.pendingScriptMatch || !entry.pendingDecisionResolver) {
      throw new DomainError("This media item is not waiting for a static script decision.", "conflict");
    }
    const resolveDecision: (decision: WatermarkScriptDecision) => void = entry.pendingDecisionResolver;
    entry.pendingScriptMatch = null;
    entry.pendingDecisionResolver = null;
    resolveDecision(decision);
    return this.toView(entry);
  }

  async updateWatermarkScriptVersion(itemId: string): Promise<WatermarkItemView> {
    await this.ready();
    const entry: QueueEntry | undefined = this.items.find((x) => x.id === itemId);
    if (!entry) throw new DomainError("Media item not found.", "not_found");
    if (!entry.versionUpdate) {
      throw new DomainError("This media item has no static script version to save.", "conflict");
    }
    if (entry.versionUpdate.saved) {
      return this.toView(entry);
    }
    if (!entry.versionUpdate.ready || !entry.versionCandidate) {
      throw new DomainError(
        entry.versionUpdate.reason || "No verified script version is available for this item.",
        "conflict",
      );
    }
    const updated: CustomWatermarkScript = addWatermarkScriptVersion(
      {
        scriptId: entry.versionUpdate.scriptId,
        scriptSource: entry.versionCandidate.scriptSource,
        ...(entry.versionCandidate.description !== undefined
          ? { description: entry.versionCandidate.description }
          : {}),
      },
      this.repoRoot,
    );
    entry.versionCandidate = null;
    entry.versionUpdate = {
      ...entry.versionUpdate,
      scriptFile: updated.scriptFile,
      scriptName: updated.name,
      saved: true,
      ...(updated.version !== undefined ? { version: updated.version } : {}),
    };
    entry.logs.push(
      `Saved static script version ${updated.id} (${updated.name}) → ${updated.scriptFile} (v${updated.version})`,
    );
    await this.saveAttempt(entry);
    return this.toView(entry);
  }

  async engineStatus(): Promise<WatermarkEngineStatus> {
    if (!this.apiKey.trim()) {
      return { available: false, models: [], blocked: "GEMINI_API_KEY is not set. Add it in Settings → Connections." };
    }
    return { available: true, models: GEMINI_MODELS };
  }

  private toView(entry: QueueEntry): WatermarkItemView {
    return {
      id: entry.id,
      media: entry.media,
      hasThumb: Boolean(entry.thumbPath && existsSync(entry.thumbPath)),
      status: entry.status,
      model: entry.model,
      ...(entry.scriptId ? { scriptId: entry.scriptId } : {}),
      ...(entry.scriptVersion !== null ? { scriptVersion: entry.scriptVersion } : {}),
      started: entry.started,
      finished: entry.finished,
      phase: entry.phase,
      progress: entry.progress,
      cancel: entry.cancel,
      error: entry.error,
      logCount: entry.logs.length,
      result: entry.result,
      ...(entry.pendingScriptMatch ? { pendingScriptMatch: entry.pendingScriptMatch } : {}),
      ...(entry.exportedScript ? { exportedScript: entry.exportedScript } : {}),
      ...(entry.versionUpdate ? { versionUpdate: entry.versionUpdate } : {}),
    };
  }

  async status(itemId?: string, logOffset = 0): Promise<WatermarkStatusView> {
    await this.ready();
    const target: QueueEntry | null =
      (itemId ? this.items.find((item) => item.id === itemId) : null) ??
      (this.activeItemId ? this.items.find((item) => item.id === this.activeItemId) : null) ??
      this.items[0] ??
      null;

    let logs: string[] = [];
    let start: number = 0;
    let logNext: number = 0;
    let logMore: boolean = false;
    if (target) {
      start = itemId === target.id ? Math.min(Math.max(0, logOffset), target.logs.length) : 0;
      logs = target.logs.slice(start, start + LOG_PAGE_SIZE);
      logNext = start + logs.length;
      logMore = logNext < target.logs.length;
    }

    return {
      supported: true,
      running: this.batchRunning,
      activeItemId: this.activeItemId,
      uploading: this.uploadingCount > 0,
      items: this.items.map((entry) => this.toView(entry)),
      scripts: listCustomWatermarkScripts(this.repoRoot),
      logsItemId: target?.id ?? null,
      logs,
      logOffset: start,
      logNext,
      logMore,
    };
  }

  private logPhase(entry: QueueEntry) {
    const mode: "Custom" | "General" = this.mode === "general" ? "General" : "Custom";
    const name: string = sanitizeLogLine(entry.media.name);
    const phase: string = sanitizeLogLine(entry.phase)
      .replace(/[\x00-\x1f]+/g, " ")
      .slice(0, 240);
    const message: string = `Watermark ${mode} · ${name} · ${phase}`;
    const data: {
      itemId: string;
      mode: WatermarkMode;
      name: string;
      kind: WatermarkMediaKind;
      status: WatermarkItemStatus;
      phase: string;
    } = { itemId: entry.id, mode: this.mode, name, kind: entry.media.kind, status: entry.status, phase };
    if (entry.status === WatermarkItemStatus.FAILED) this.log.error(message, data);
    else this.log.info(message, data);
  }

  private setPhase(entry: QueueEntry, phase: string, status = entry.status) {
    if (entry.phase === phase && entry.status === status) return;
    entry.phase = phase;
    entry.status = status;
    this.logPhase(entry);
  }

  private async createEntry(
    id: string,
    folder: string,
    filePath: string,
    media: WatermarkMediaInfo,
  ): Promise<QueueEntry> {
    await this.ready();
    const thumbPath: string | null = buildThumbnail(filePath, media.kind, join(folder, "thumb.jpg"), media.durationSec);
    const entry: QueueEntry = { ...newEntry(id, folder, filePath, media), thumbPath };
    await this.options.historyRepo?.addItem(this.mode, id, media, Date.now());
    this.items.push(entry);
    this.logPhase(entry);
    return entry;
  }

  async uploadFile(filename: string, bytes: Uint8Array): Promise<WatermarkItemView> {
    const info: { kind: WatermarkMediaKind; ext: string; mime: string } | null = classifyWatermarkMedia(filename);
    if (!info) throw new DomainError("Unsupported file type.", "invalid");
    this.uploadingCount += 1;
    const id: string = randomId(10);
    const folder: string = join(this.uploadsDir, id);
    try {
      mkdirSync(folder, { recursive: true });
      const target: string = join(folder, filename);
      writeFileSync(target, bytes);
      const meta: ProbeMeta = probeMedia(target);
      const entry: QueueEntry = await this.createEntry(id, folder, target, {
        name: filename,
        kind: info.kind,
        mime: info.mime,
        bytes: bytes.byteLength,
        width: meta.width,
        height: meta.height,
        durationSec: meta.durationSec,
      });
      return this.toView(entry);
    } catch (err) {
      safeRm(folder);
      throw err;
    } finally {
      this.uploadingCount -= 1;
    }
  }

  async removeItem(itemId: string): Promise<void> {
    await this.ready();
    const index: number = this.items.findIndex((item) => item.id === itemId);
    if (index < 0) throw new DomainError("Media item not found.", "not_found");
    const entry: QueueEntry = this.items[index]!;
    if (entry.status === WatermarkItemStatus.RUNNING) {
      throw new DomainError("Stop processing before removing the currently running item.", "conflict");
    }
    this.items.splice(index, 1);
    try {
      await this.options.historyRepo?.removeItem(itemId, Date.now());
    } catch (error) {
      this.items.splice(index, 0, entry);
      throw error;
    }
    safeRm(entry.folder);
    safeRm(join(this.outputsDir, entry.id));
    safeRm(join(this.workDir, entry.id));
  }

  async reorderItems(ids: string[]): Promise<WatermarkItemView[]> {
    await this.ready();
    const map: Map<string, QueueEntry> = new Map(this.items.map((item) => [item.id, item]));
    const next: QueueEntry[] = [];
    const seen: Set<string> = new Set<string>();
    for (const id of ids) {
      const item: QueueEntry | undefined = map.get(id);
      if (item && !seen.has(id)) {
        next.push(item);
        seen.add(id);
      }
    }
    for (const item of this.items) {
      if (!seen.has(item.id)) next.push(item);
    }
    this.items = next;
    await this.options.historyRepo?.reorder(next.map(({ id }) => id));
    return this.items.map((entry) => this.toView(entry));
  }

  async start(
    options: WatermarkRunOptions,
    itemId?: string,
    readyOnly: boolean = false,
  ): Promise<{ started: true; count: number }> {
    await this.ready();
    const scriptId: string | null = "scriptId" in options ? options.scriptId : null;
    const requestedVersion: number | undefined = "scriptVersion" in options ? options.scriptVersion : undefined;
    const selectedScript: CustomWatermarkScript | undefined = scriptId
      ? getCustomWatermarkScript(scriptId, this.repoRoot, requestedVersion)
      : undefined;
    if (this.mode === "custom" ? !selectedScript : scriptId !== null) {
      throw new DomainError("Unsupported watermark processor for this queue.", "invalid");
    }
    if (this.batchCancel) {
      throw new DomainError("Wait for the queue to stop before starting again.", "conflict");
    }
    if (this.batchRunning && itemId === undefined) {
      throw new DomainError("Watermark removal is already running.", "conflict");
    }
    let targets: QueueEntry[];
    if (itemId !== undefined) {
      const entry: QueueEntry | undefined = this.items.find((item) => item.id === itemId);
      if (!entry || !existsSync(entry.sourcePath)) throw new DomainError("Media item not found.", "not_found");
      if (readyOnly && entry.status !== WatermarkItemStatus.READY)
        throw new DomainError("This item is no longer ready.", "conflict");
      if (!readyOnly && entry.status !== WatermarkItemStatus.CANCELLED)
        throw new DomainError("Only stopped items can be retried.", "conflict");
      targets = [entry];
    } else {
      if (!this.items.length) {
        throw new DomainError("Upload a video or image first.", "invalid");
      }
      targets = this.items.filter((entry) => canStartWatermarkItem(entry.status) && existsSync(entry.sourcePath));
      if (!targets.length) {
        throw new DomainError("No ready, failed, or stopped media with an available source file.", "invalid");
      }
    }

    for (const entry of targets) {
      entry.status = WatermarkItemStatus.QUEUED;
      entry.attemptId = null;
      entry.model = "model" in options ? options.model : null;
      entry.scriptId = scriptId;
      entry.scriptVersion = selectedScript?.version ?? null;
      entry.started = null;
      entry.finished = null;
      entry.progress = null;
      entry.cancel = false;
      entry.error = null;
      entry.result = null;
      entry.outputPath = null;
      entry.logs = [];
      entry.abort = null;
      entry.pendingScriptMatch = null;
      entry.pendingDecisionResolver = null;
      entry.exportedScript = null;
      entry.versionUpdate = null;
      entry.versionCandidate = null;
      this.setPhase(entry, "Queued", WatermarkItemStatus.QUEUED);
    }

    if (!this.batchRunning) {
      this.batchRunning = true;
      void this.runBatch();
    }
    return { started: true, count: targets.length };
  }

  private async runBatch(): Promise<void> {
    try {
      while (!this.batchCancel) {
        // Pick the next queued item in current list order (respects drag-to-sort!)
        const next: QueueEntry | undefined = this.items.find((entry) => entry.status === WatermarkItemStatus.QUEUED);
        if (!next) break;
        this.activeItemId = next.id;
        await this.runSingleItem(next);
      }
    } finally {
      for (const entry of this.items) {
        if (entry.status === WatermarkItemStatus.QUEUED) {
          this.setPhase(entry, "Ready", WatermarkItemStatus.READY);
        }
      }
      this.activeItemId = null;
      this.batchRunning = false;
      this.batchCancel = false;
    }
  }

  private waitForScriptDecision(entry: QueueEntry, signal: AbortSignal): Promise<WatermarkScriptDecision> {
    return new Promise<WatermarkScriptDecision>((resolveDecision, rejectDecision) => {
      if (signal.aborted) {
        rejectDecision(signal.reason instanceof Error ? signal.reason : new Error("Stopped by user."));
        return;
      }
      const onAbort: () => void = () => {
        entry.pendingScriptMatch = null;
        entry.pendingDecisionResolver = null;
        rejectDecision(signal.reason instanceof Error ? signal.reason : new Error("Stopped by user."));
      };
      signal.addEventListener("abort", onAbort, { once: true });
      entry.pendingDecisionResolver = (decision: WatermarkScriptDecision) => {
        signal.removeEventListener("abort", onAbort);
        resolveDecision(decision);
      };
    });
  }

  private async runSingleItem(entry: QueueEntry): Promise<void> {
    const { model, scriptId, scriptVersion }: QueueEntry = entry;
    const initialScript: CustomWatermarkScript | undefined = scriptId
      ? getCustomWatermarkScript(scriptId, this.repoRoot, scriptVersion ?? undefined)
      : undefined;
    const runFolder: string = join(this.workDir, entry.id);
    const outExt: string = entry.media.kind === "video" ? ".mp4" : extname(entry.media.name).toLowerCase() || ".png";
    const stem: string = entry.media.name.replace(/\.[^.]+$/, "");
    const outName: string = `${stem}_clean${outExt}`;
    const outPath: string = join(this.outputsDir, entry.id, outName);

    entry.attemptId = randomId(12);
    entry.started = Date.now();
    entry.finished = null;
    this.setPhase(
      entry,
      initialScript ? `Starting ${initialScript.name} watermark script` : "Classifying watermark type",
      WatermarkItemStatus.RUNNING,
    );
    entry.progress = null;
    entry.cancel = false;
    entry.error = null;
    entry.pendingScriptMatch = null;
    entry.pendingDecisionResolver = null;
    entry.exportedScript = null;
    entry.versionUpdate = null;
    entry.versionCandidate = null;
    const controller: AbortController = new AbortController();
    entry.abort = controller;
    entry.logs = [initialScript ? entry.phase : `Starting watermark removal with Gemini (${model})…`];
    await this.saveAttempt(entry);
    const saving: NodeJS.Timeout = setInterval(() => void this.saveAttempt(entry), SAVE_EVERY_MS);

    const classifyFn: typeof customRunner.classifyWatermarkWithScripts =
      this.options.classifyFn ?? customRunner.classifyWatermarkWithScripts;
    const runScriptFn: typeof customRunner.runCustomWatermarkScript =
      this.options.runScriptFn ?? customRunner.runCustomWatermarkScript;
    const exportScriptFn: typeof exportScript.autoExportWatermarkScript =
      this.options.exportScriptFn ?? exportScript.autoExportWatermarkScript;
    const prepareScriptFn: typeof exportScript.prepareWatermarkScript =
      this.options.prepareScriptFn ?? exportScript.prepareWatermarkScript;

    const runStaticScript: (targetScript: CustomWatermarkScript) => Promise<void> = async (
      targetScript: CustomWatermarkScript,
    ) => {
      const candidatePath: string = join(runFolder, `candidate${outExt}`);
      await runScriptFn({
        scriptId: targetScript.id,
        scriptVersion: targetScript.version ?? 1,
        inputPath: entry.sourcePath,
        outputPath: candidatePath,
        workDir: runFolder,
        signal: controller.signal,
        repoRoot: this.repoRoot,
        onStep: (id, message) => {
          this.setPhase(entry, message);
          entry.logs.push(CUSTOM_WATERMARK_STEP_PREFIX + JSON.stringify({ id, message }));
        },
        onLog: (message) => entry.logs.push(message),
      });
      controller.signal.throwIfAborted();
      if (!statSync(candidatePath).size) throw new Error("The script produced an empty output.");
      mkdirSync(resolve(outPath, ".."), { recursive: true });
      renameSync(candidatePath, outPath);
    };

    try {
      if (this.mode === "custom" && !initialScript)
        throw new Error("The selected watermark script version is no longer registered.");
      mkdirSync(runFolder, { recursive: true });
      if (initialScript) {
        await runStaticScript(initialScript);
      } else {
        // Feature #1: Classify media against existing static scripts before launching an AI session.
        entry.logs.push("PHASE Reading media and classifying watermark type");
        const match: WatermarkClassificationMatch | null = await classifyFn({
          inputPath: entry.sourcePath,
          workDir: runFolder,
          signal: controller.signal,
          repoRoot: this.repoRoot,
          mediaSize: { width: entry.media.width, height: entry.media.height },
          onLog: (msg) => entry.logs.push(msg),
        });
        controller.signal.throwIfAborted();

        let useStaticScript: CustomWatermarkScript | null = null;
        if (match) {
          entry.pendingScriptMatch = {
            scriptId: match.script.id,
            scriptName: match.script.name,
            scriptFile: match.script.scriptFile,
            version: match.script.version ?? 1,
            message: match.message,
          };
          this.setPhase(entry, `Paused · static script available (${match.script.name})`);
          entry.logs.push(`PHASE Static script available (${match.script.name}) — paused awaiting user confirmation`);

          const decision: WatermarkScriptDecision = await this.waitForScriptDecision(entry, controller.signal);
          controller.signal.throwIfAborted();

          if (decision === "use-script") {
            useStaticScript = match.script;
            entry.scriptId = match.script.id;
            entry.scriptVersion = match.script.version ?? 1;
            this.setPhase(entry, `Using ${match.script.name} static script`);
            entry.logs.push(`PHASE User accepted static script (${match.script.name}) — stopping AI session`);
          } else {
            this.setPhase(entry, "Starting Gemini analysis");
            entry.logs.push(`PHASE User declined static script (${match.script.name}) — continuing AI session`);
          }
        } else {
          this.setPhase(entry, "Starting Gemini analysis");
          entry.logs.push("PHASE No existing static script matched — continuing AI session");
        }

        if (useStaticScript) {
          await runStaticScript(useStaticScript);
        } else {
          const onOutputReady: () => void = () => {
            entry.abort = null;
            entry.progress = 99;
            this.setPhase(entry, "Finalizing output");
            entry.logs.push(`PHASE ${entry.phase}`);
          };
          const repairResult: void | GeminiRemovalResult = this.options.generalRepairFn
            ? await this.options.generalRepairFn({
                sourcePath: entry.sourcePath,
                kind: entry.media.kind,
                outputPath: outPath,
                workDir: runFolder,
                model: entry.model!,
                signal: controller.signal,
                onPhase: (phase) => this.setPhase(entry, phase),
                onLog: (line) => entry.logs.push(line),
                onOutputReady,
              })
            : await this.runGeneralRepair(entry, runFolder, outPath, controller.signal, onOutputReady);

          // Feature #2: For a novel watermark type, auto-export a reusable static script in the local script registry.
          if (!match) {
            try {
              const exported: AutoExportScriptResult = await exportScriptFn({
                sourcePath: entry.sourcePath,
                cleanPath: outPath,
                kind: entry.media.kind,
                workDir: runFolder,
                mediaSize: { width: entry.media.width, height: entry.media.height },
                nameHint: repairResult?.agentSummary || entry.media.name,
                ...(repairResult?.repairScript !== undefined ? { repairScript: repairResult?.repairScript } : {}),
                ...(repairResult?.sourceExt !== undefined ? { sourceExt: repairResult.sourceExt } : {}),
                ...(repairResult?.candidateName !== undefined ? { candidateName: repairResult.candidateName } : {}),
                repoRoot: this.repoRoot,
                signal: controller.signal,
                onPhase: (phase) => {
                  this.setPhase(entry, phase);
                  entry.logs.push(`PHASE ${phase}`);
                },
                onLog: (msg) => entry.logs.push(msg),
              });
              if (exported.exported && exported.script) {
                entry.exportedScript = {
                  id: exported.script.id,
                  name: exported.script.name,
                  scriptFile: exported.script.scriptFile,
                };
              }
            } catch (exportErr) {
              if (controller.signal.aborted) throw exportErr;
              const em: string = errorMessage(exportErr);
              entry.logs.push(`Auto-export warning: ${sanitizeLogLine(em)}`);
            }
          } else {
            // Prepare a verified version after the user chooses AI over a matched script.
            try {
              const prepared: PreparedWatermarkScript = await prepareScriptFn({
                sourcePath: entry.sourcePath,
                cleanPath: outPath,
                kind: entry.media.kind,
                workDir: runFolder,
                mediaSize: { width: entry.media.width, height: entry.media.height },
                nameHint: repairResult?.agentSummary || entry.media.name,
                nameOverride: match.script.name,
                targetVersion:
                  (getCustomWatermarkScript(match.script.id, this.repoRoot)?.version ?? match.script.version ?? 1) + 1,
                ...(repairResult?.repairScript !== undefined ? { repairScript: repairResult?.repairScript } : {}),
                ...(repairResult?.sourceExt !== undefined ? { sourceExt: repairResult.sourceExt } : {}),
                ...(repairResult?.candidateName !== undefined ? { candidateName: repairResult.candidateName } : {}),
                preferAiRepair: true,
                signal: controller.signal,
                onPhase: (phase) => {
                  this.setPhase(entry, phase);
                  entry.logs.push(`PHASE ${phase}`);
                },
                onLog: (msg) => entry.logs.push(msg),
              });
              if (prepared.ok && prepared.scriptSource) {
                entry.versionCandidate = {
                  scriptSource: prepared.scriptSource,
                  ...(prepared.description !== undefined ? { description: prepared.description } : {}),
                };
                entry.versionUpdate = {
                  scriptId: match.script.id,
                  scriptName: match.script.name,
                  scriptFile: match.script.scriptFile,
                  ready: true,
                  saved: false,
                };
                entry.logs.push(
                  `New static script version ready for ${match.script.name}. Select Update version in the result to save it.`,
                );
              } else {
                entry.versionUpdate = {
                  scriptId: match.script.id,
                  scriptName: match.script.name,
                  scriptFile: match.script.scriptFile,
                  ready: false,
                  saved: false,
                  ...(prepared.reason !== undefined ? { reason: prepared.reason } : {}),
                };
              }
            } catch (prepErr) {
              if (controller.signal.aborted) throw prepErr;
              const em: string = errorMessage(prepErr);
              entry.logs.push(`Script version preparation warning: ${sanitizeLogLine(em)}`);
              entry.versionUpdate = {
                scriptId: match.script.id,
                scriptName: match.script.name,
                scriptFile: match.script.scriptFile,
                ready: false,
                saved: false,
                reason: sanitizeLogLine(em),
              };
            }
          }
        }
      }

      controller.signal.throwIfAborted();
      const outStats: Stats = statSync(outPath);
      entry.outputPath = outPath;
      entry.result = {
        name: outName,
        kind: entry.media.kind,
        mime: WATERMARK_MIME[outExt] ?? entry.media.mime,
        bytes: outStats.size,
      };
      entry.progress = 100;
      this.setPhase(entry, "Complete", WatermarkItemStatus.COMPLETED);
      entry.logs.push(`Remove watermark successfully · ${outName}`);
    } catch (err) {
      const msg: string = errorMessage(err);
      if (entry.cancel || this.batchCancel) {
        this.setPhase(entry, "Stopped", WatermarkItemStatus.CANCELLED);
        entry.logs.push("Job stopped by user.");
      } else {
        entry.error = msg;
        this.setPhase(entry, "Needs attention", WatermarkItemStatus.FAILED);
        entry.logs.push(`ERROR: ${msg}`);
      }
    } finally {
      entry.pendingScriptMatch = null;
      entry.pendingDecisionResolver = null;
      entry.finished = Date.now();
      entry.abort = null;
      safeRm(runFolder);
      clearInterval(saving);
      await this.saveAttempt(entry);
    }
  }

  private async runGeneralRepair(
    entry: QueueEntry,
    _runFolder: string,
    outPath: string,
    signal: AbortSignal,
    onOutputReady: () => void,
  ): Promise<GeminiRemovalResult | void> {
    const frameSize: { width: number; height: number } | null =
      entry.media.width && entry.media.height ? { width: entry.media.width, height: entry.media.height } : null;
    const validateOutput: (candidatePath: string) => boolean = (candidatePath) => {
      try {
        const probed: ProbeMeta = probeMedia(candidatePath);
        if (!frameSize) return true;
        return probed.width === frameSize.width && probed.height === frameSize.height;
      } catch {
        return false;
      }
    };
    const onLog: (line: string) => void = (line) => {
      entry.logs.push(line);
      const progressMatch: RegExpExecArray | null = /^PROGRESS\s+(\d+)\s+(.+)$/.exec(line);
      const nextProgress: number = progressMatch ? Math.min(98, Number(progressMatch[1])) : 0;
      if (progressMatch?.[2] && nextProgress >= (entry.progress ?? 0)) {
        entry.progress = nextProgress;
        this.setPhase(entry, progressMatch[2]);
      }
    };

    return runGeminiApiRemoval({
      sourcePath: entry.sourcePath,
      kind: entry.media.kind,
      outputPath: outPath,
      apiKey: this.apiKey,
      model: entry.model!,
      frameSize,
      signal,
      onPhase: (phase) => this.setPhase(entry, phase),
      onOutputReady,
      onLog,
      validateOutput,
    });
  }

  private requestItemStop(entry: QueueEntry): boolean {
    if (entry.cancel) return true;
    if (!entry.abort) return false;
    entry.cancel = true;
    this.setPhase(entry, "Stopping");
    entry.logs.push("STOP REQUESTED: stopping watermark removal…");
    entry.abort.abort(new Error("Stopped by user."));
    return true;
  }

  async stop(itemId?: string): Promise<{ stopping: boolean }> {
    await this.ready();
    if (itemId !== undefined) {
      const entry: QueueEntry | undefined = this.items.find((item) => item.id === itemId);
      if (!entry) throw new DomainError("Media item not found.", "not_found");
      if (entry.status === WatermarkItemStatus.QUEUED) {
        entry.cancel = true;
        this.setPhase(entry, "Stopped", WatermarkItemStatus.CANCELLED);
        entry.finished = Date.now();
        entry.logs.push("Job stopped by user.");
        return { stopping: true };
      }
      if (entry.status !== WatermarkItemStatus.RUNNING) return { stopping: false };
      return { stopping: this.requestItemStop(entry) };
    }

    if (!this.batchRunning) return { stopping: false };
    this.batchCancel = true;
    const active: QueueEntry | null | undefined = this.activeItemId
      ? this.items.find((item) => item.id === this.activeItemId)
      : null;
    if (active?.status === WatermarkItemStatus.RUNNING) this.requestItemStop(active);
    return { stopping: true };
  }

  async readThumb(itemId: string): Promise<{ bytes: Uint8Array; mime: string } | null> {
    await this.ready();
    const entry: QueueEntry | undefined = this.items.find((item) => item.id === itemId);
    if (!entry?.thumbPath || !existsSync(entry.thumbPath)) return null;
    const ext: string = extname(entry.thumbPath).toLowerCase();
    return {
      bytes: new Uint8Array(readFileSync(entry.thumbPath)),
      mime: WATERMARK_MIME[ext] ?? "image/jpeg",
    };
  }

  async readMedia(
    itemId: string,
    which: "before" | "after",
    rangeHeader?: string | null,
  ): Promise<WatermarkMediaSlice | null> {
    await this.ready();
    const entry: QueueEntry | undefined = this.items.find((item) => item.id === itemId);
    if (!entry) return null;
    const filePath: string | null = which === "before" ? entry.sourcePath : entry.outputPath;
    if (!filePath || !existsSync(filePath)) return null;

    const total: number = statSync(filePath).size;
    let start: number = 0;
    let end: number = total - 1;
    let partial: boolean = false;

    if (rangeHeader) {
      const rangeMatch: RegExpExecArray | null = /^bytes=(\d*)-(\d*)$/.exec(rangeHeader.trim());
      if (!rangeMatch || (!rangeMatch[1] && !rangeMatch[2])) throw new DomainError("Invalid byte range.", "invalid");
      if (rangeMatch[1]) {
        start = Number(rangeMatch[1]);
        end = rangeMatch[2] ? Math.min(Number(rangeMatch[2]), total - 1) : total - 1;
      } else {
        start = Math.max(0, total - Number(rangeMatch[2]));
      }
      if (start > end || start >= total) throw new DomainError("Byte range out of bounds.", "invalid");
      partial = true;
    }

    const length: number = end - start + 1;
    const buffer: Uint8Array<ArrayBuffer> = new Uint8Array(length);
    const fileDescriptor: number = openSync(filePath, "r");
    try {
      let read: number = 0;
      while (read < length) {
        const bytesRead: number = readSync(fileDescriptor, buffer, read, length - read, start + read);
        if (bytesRead <= 0) break;
        read += bytesRead;
      }
    } finally {
      closeSync(fileDescriptor);
    }

    const ext: string = extname(filePath).toLowerCase();
    const name: string = which === "before" ? entry.media.name : (entry.result?.name ?? entry.media.name);
    return {
      bytes: buffer,
      total,
      start,
      end,
      partial,
      mime: WATERMARK_MIME[ext] ?? "application/octet-stream",
      name,
    };
  }
}

export type { LocalWatermarkRunnerOptions };
