import type { LocalWatermarkRunnerOptions } from "./model/local-watermark-runner-options";
import { canStartWatermarkItem, WatermarkItemStatus } from "../domain/types";
import { spawnSync, type ChildProcess } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  openSync,
  closeSync,
  readFileSync,
  readSync,
  readdirSync,
  renameSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { homedir } from "node:os";
import { extname, join, resolve } from "node:path";
import { createInterface } from "node:readline";
import { DomainError } from "../../shared/domain/valueobject/domain-error";
import { quietLog, type Log } from "../../shared/domain/port/logger";
import type {
  AntigravityAccountStatus,
  AntigravityAuthMode,
  WatermarkItemView,
  WatermarkMediaInfo,
  WatermarkMediaKind,
  WatermarkMediaSlice,
  WatermarkMode,
  WatermarkRunOptions,
  WatermarkRunner,
  WatermarkScriptDecision,
  WatermarkStatusView,
} from "../domain/types";
import { CUSTOM_WATERMARK_STEP_PREFIX, type CustomWatermarkScript } from "../domain/custom-scripts";
import {
  DEFAULT_REPO_ROOT,
  getCustomWatermarkScript,
  listCustomWatermarkScripts,
  addWatermarkScriptVersion,
  renameRegisteredWatermarkScript,
} from "./custom-scripts-node";
import * as customRunner from "./custom-runner-node";
import * as exportScript from "./export-script-node";
import { classifyWatermarkMedia, VIDEO_EXTENSIONS, IMAGE_EXTENSIONS, WATERMARK_MIME } from "../domain/service";
import {
  buildAcpEnv,
  extractLoginUrl,
  findAgyExecutable,
  findPythonExecutable,
  randomId,
  readAntigravityModels,
  readAntigravityQuota,
  runAntigravityRemoval,
  safeRm,
  sanitizeLogLine,
  spawnBin,
  spawnBinSync,
  whichBin,
  type AntigravityRemovalResult,
} from "./acp";
import type { ProbeMeta } from "./model/probe-meta";
import type { QueueEntry } from "./model/queue-entry";

const MAX_URL_BYTES: number = 500 * 1024 * 1024;
const ACCOUNT_CACHE_MS: 30000 = 30_000;
const LOG_PAGE_SIZE: 1000 = 1000;

function probeMedia(filePath: string): ProbeMeta {
  const ffprobe: string | null = whichBin("ffprobe");
  if (!ffprobe) return { width: null, height: null, durationSec: null };
  const result: import("node:child_process").SpawnSyncReturns<string> = spawnSync(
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
    const result: import("node:child_process").SpawnSyncReturns<string> = spawnSync(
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
    const fallbackResult: import("node:child_process").SpawnSyncReturns<string> = spawnSync(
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
  const result: import("node:child_process").SpawnSyncReturns<string> = spawnSync(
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

function buildVideoContactSheet(videoPath: string, outPath: string, durationSec: number | null): void {
  const ffmpeg: string | null = whichBin("ffmpeg");
  if (!ffmpeg) throw new Error("ffmpeg was not found on PATH.");
  const duration: number = durationSec && durationSec > 0.2 ? durationSec : 5;
  const fpsFilter: number = Math.max(0.1, 6 / duration);
  const videoFilter: string = `fps=${fpsFilter.toFixed(4)},scale=420:-2:force_original_aspect_ratio=decrease,pad=420:ceil(ih/2)*2:(ow-iw)/2:0:black,tile=3x2`;
  const result: import("node:child_process").SpawnSyncReturns<string> = spawnSync(
    ffmpeg,
    ["-nostdin", "-v", "error", "-y", "-i", videoPath, "-vf", videoFilter, "-frames:v", "1", "-q:v", "4", outPath],
    { encoding: "utf8", timeout: 60_000, windowsHide: true },
  );
  if (result.status !== 0 || !existsSync(outPath) || statSync(outPath).size === 0) {
    const fallbackResult: import("node:child_process").SpawnSyncReturns<string> = spawnSync(
      ffmpeg,
      [
        "-nostdin",
        "-v",
        "error",
        "-y",
        "-i",
        videoPath,
        "-vf",
        "scale=960:-2:force_original_aspect_ratio=decrease",
        "-frames:v",
        "1",
        "-q:v",
        "4",
        outPath,
      ],
      { encoding: "utf8", timeout: 30_000, windowsHide: true },
    );
    if (fallbackResult.status !== 0 || !existsSync(outPath) || statSync(outPath).size === 0) {
      throw new Error("FFmpeg could not extract preview frames from the video.");
    }
  }
}

function prepareImageReference(imagePath: string, outPath: string): { path: string; mime: string } {
  const ext: string = extname(imagePath).toLowerCase();
  const size: number = statSync(imagePath).size;
  if (size <= 4 * 1024 * 1024 && (ext === ".jpg" || ext === ".jpeg" || ext === ".png" || ext === ".webp")) {
    return { path: imagePath, mime: WATERMARK_MIME[ext] ?? "image/jpeg" };
  }
  const ffmpeg: string | null = whichBin("ffmpeg");
  if (!ffmpeg) return { path: imagePath, mime: WATERMARK_MIME[ext] ?? "image/jpeg" };
  const result: import("node:child_process").SpawnSyncReturns<string> = spawnSync(
    ffmpeg,
    [
      "-nostdin",
      "-v",
      "error",
      "-y",
      "-i",
      imagePath,
      "-vf",
      "scale='min(1600,iw)':'min(1600,ih)':force_original_aspect_ratio=decrease",
      "-q:v",
      "3",
      outPath,
    ],
    { encoding: "utf8", timeout: 30_000, windowsHide: true },
  );
  if (result.status === 0 && existsSync(outPath) && statSync(outPath).size > 0) {
    return { path: outPath, mime: "image/jpeg" };
  }
  return { path: imagePath, mime: WATERMARK_MIME[ext] ?? "image/jpeg" };
}

function extFromContentType(contentType: string): string | null {
  const base: string = (contentType.split(";")[0] ?? "").trim().toLowerCase();
  const map: Record<string, string> = {
    "video/mp4": ".mp4",
    "video/quicktime": ".mov",
    "video/x-matroska": ".mkv",
    "video/x-msvideo": ".avi",
    "video/x-m4v": ".m4v",
    "video/webm": ".webm",
    "image/jpeg": ".jpg",
    "image/jpg": ".jpg",
    "image/png": ".png",
    "image/webp": ".webp",
  };
  return map[base] ?? null;
}

function filenameFromUrl(url: string, fallbackExt: string): string {
  try {
    const parsedUrl: import("node:url").URL = new URL(url);
    const segment: string = decodeURIComponent(parsedUrl.pathname.split("/").pop() ?? "")
      .replace(/[<>:"|?*\x00-\x1f]/g, "_")
      .trim();
    if (segment && classifyWatermarkMedia(segment)) return segment.slice(0, 120);
    const stem: string = (
      segment.replace(/\.[^.]+$/, "") ||
      parsedUrl.hostname.replace(/[^a-z0-9.-]/gi, "_") ||
      "media"
    ).slice(0, 80);
    return stem + fallbackExt;
  } catch {
    return "media" + fallbackExt;
  }
}

function findYtDlpCommand(): { cmd: string; prefix: string[] } | null {
  if (process.env.YTDLP_PATH && existsSync(process.env.YTDLP_PATH)) {
    return { cmd: process.env.YTDLP_PATH, prefix: [] };
  }
  const bin: string | null = whichBin("yt-dlp");
  if (bin) return { cmd: bin, prefix: [] };
  if (process.platform === "win32") {
    const home: string = homedir();
    const candidates: string[] = [
      join(home, "AppData", "Local", "Microsoft", "WinGet", "Links", "yt-dlp.exe"),
      join(home, "AppData", "Roaming", "Python", "Python312", "Scripts", "yt-dlp.exe"),
      "C:\\Python312\\Scripts\\yt-dlp.exe",
    ];
    for (const candidate of candidates) {
      if (existsSync(candidate)) return { cmd: candidate, prefix: [] };
    }
  }
  const pythonExe: string | null = findPythonExecutable();
  if (pythonExe) {
    const check: import("node:child_process").SpawnSyncReturns<string> = spawnSync(
      pythonExe,
      ["-m", "yt_dlp", "--version"],
      { encoding: "utf8", timeout: 5_000, windowsHide: true },
    );
    if (check.status === 0) return { cmd: pythonExe, prefix: ["-m", "yt_dlp"] };
  }
  return null;
}

function extractOgMediaUrl(html: string, baseUrl: string): string | null {
  const patterns: RegExp[] = [
    /<meta[^>]+property=["']og:video(?::secure_url|:url)?["'][^>]+content=["']([^"']+)["']/i,
    /<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:video(?::secure_url|:url)?["']/i,
    /<meta[^>]+property=["']og:image(?::secure_url|:url)?["'][^>]+content=["']([^"']+)["']/i,
    /<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:image(?::secure_url|:url)?["']/i,
  ];
  for (const pattern of patterns) {
    const match: RegExpExecArray | null = pattern.exec(html);
    if (!match?.[1]) continue;
    try {
      const resolved: import("node:url").URL = new URL(match[1].replace(/&amp;/g, "&"), baseUrl);
      if (resolved.protocol === "http:" || resolved.protocol === "https:") return resolved.toString();
    } catch {}
  }
  return null;
}

/** Local Node runner: manages a combined multi-file upload/URL queue, thumbnails, Antigravity ACP, and per-item previews. */
export class LocalWatermarkRunner implements WatermarkRunner {
  private readonly rootDir: string;
  private readonly uploadsDir: string;
  private readonly outputsDir: string;
  private readonly workDir: string;
  private readonly modeFile: string;
  private authMode: AntigravityAuthMode = "oauth";

  private items: QueueEntry[] = [];
  private batchRunning: boolean = false;
  private batchCancel: boolean = false;
  private activeItemId: string | null = null;
  private uploadingCount: number = 0;
  private fetchingUrl: boolean = false;

  private accountCache: { data: AntigravityAccountStatus; at: number } | null = null;
  private accountRefresh: Promise<AntigravityAccountStatus> | null = null;
  private authPending: "authenticate" | "sign-out" | null = null;
  private authUrl: string | null = null;
  private authNeedsCode: boolean = false;
  private authError: string | null = null;
  private authSession: {
    proc: ChildProcess;
    timer: ReturnType<typeof setTimeout>;
    done: Promise<void>;
    cleanup: () => void;
    cancelled: boolean;
  } | null = null;

  constructor(
    dataDir: string,
    private apiKey: string,
    private http: typeof fetch = ((input, init) => fetch(input, init)) as typeof fetch,
    private mode: WatermarkMode = "general",
    private log: Log = quietLog,
    private options: LocalWatermarkRunnerOptions = {},
  ) {
    this.rootDir = mode === "custom" ? join(dataDir, "watermark", "custom") : join(dataDir, "watermark");
    this.uploadsDir = join(this.rootDir, "uploads");
    this.outputsDir = join(this.rootDir, "outputs");
    this.workDir = join(this.rootDir, "work");
    this.modeFile = join(this.rootDir, "auth-mode.json");
    mkdirSync(this.uploadsDir, { recursive: true });
    mkdirSync(this.outputsDir, { recursive: true });
    mkdirSync(this.workDir, { recursive: true });
    this.authMode = this.loadAuthMode();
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
      const msg: string = err instanceof Error ? err.message : String(err);
      if (/not found/i.test(msg)) throw new DomainError(msg, "not_found");
      if (/already exists/i.test(msg)) throw new DomainError(msg, "conflict");
      throw new DomainError(msg, "invalid");
    }
  }

  async resolveScriptDecision(itemId: string, decision: WatermarkScriptDecision): Promise<WatermarkItemView> {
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
    return this.toView(entry);
  }

  private loadAuthMode(): AntigravityAuthMode {
    try {
      if (existsSync(this.modeFile)) {
        const parsed: { mode?: string } = JSON.parse(readFileSync(this.modeFile, "utf8")) as { mode?: string };
        if (parsed.mode === "api-key" || parsed.mode === "oauth") return parsed.mode;
      }
    } catch {}
    return "oauth";
  }

  private saveAuthMode(mode: AntigravityAuthMode) {
    try {
      writeFileSync(this.modeFile, JSON.stringify({ mode }), "utf8");
    } catch {}
  }

  async setAuthMode(mode: AntigravityAuthMode): Promise<AntigravityAccountStatus> {
    if (this.batchRunning) {
      throw new DomainError("Stop the active watermark job before switching auth mode.", "conflict");
    }
    if (this.authPending) {
      throw new DomainError("Wait for the current Antigravity sign-in change to finish.", "conflict");
    }
    this.authMode = mode;
    this.authError = null;
    this.saveAuthMode(mode);
    this.accountCache = null;
    return this.accountStatus(true);
  }

  private decorateAccount(base: AntigravityAccountStatus): AntigravityAccountStatus {
    return {
      ...base,
      ...(this.authPending ? { authPending: this.authPending } : {}),
      ...(this.authUrl ? { authUrl: this.authUrl } : {}),
      ...(this.authNeedsCode ? { authNeedsCode: true } : {}),
      ...(this.authError ? { authError: this.authError } : {}),
    };
  }

  async accountStatus(forceRefresh = false): Promise<AntigravityAccountStatus> {
    if (!forceRefresh && this.accountCache && Date.now() - this.accountCache.at < ACCOUNT_CACHE_MS) {
      return this.decorateAccount(this.accountCache.data);
    }
    if (!this.accountRefresh) {
      const mode: AntigravityAuthMode = this.authMode;
      this.accountRefresh = this.probeAccount(mode).finally(() => {
        this.accountRefresh = null;
      });
    }
    const fresh: AntigravityAccountStatus = await this.accountRefresh;
    if (fresh.authMode === this.authMode) {
      this.accountCache = { data: fresh, at: Date.now() };
    }
    return this.decorateAccount(fresh);
  }

  private async probeAccount(mode: AntigravityAuthMode): Promise<AntigravityAccountStatus> {
    const apiKeySet: boolean = Boolean(this.apiKey.trim());
    if (mode === "api-key" && !apiKeySet) {
      return {
        supported: true,
        authMode: mode,
        apiKeySet,
        authenticated: false,
        available: false,
        models: [],
        blocked: "ANTIGRAVITY_API_KEY is not set in .env. Add it and restart the server, or switch to OAuth.",
      };
    }
    const exe: string | null = findAgyExecutable();
    if (!exe) {
      return {
        supported: true,
        authMode: mode,
        apiKeySet,
        authenticated: false,
        available: false,
        models: [],
        blocked: "Antigravity CLI (agy) was not found on PATH.",
      };
    }
    let models: AntigravityAccountStatus["models"] = [];
    let blocked: string = "";
    try {
      models = await readAntigravityModels(mode, this.apiKey);
      if (!models.length) blocked = "Antigravity did not report any models for this account.";
    } catch (err) {
      blocked = err instanceof Error ? err.message : String(err);
    }
    const available: boolean = models.length > 0;
    const quota:
      { groups?: import("../domain/types").AntigravityQuotaGroup[]; error?: string; updatedAt: number } | undefined =
      mode === "oauth" ? readAntigravityQuota() : undefined;
    const authenticated: boolean = mode === "api-key" ? available : available || Boolean(quota?.groups?.length);
    return {
      supported: true,
      authMode: mode,
      apiKeySet,
      authenticated,
      available,
      models,
      ...(blocked ? { blocked } : {}),
      ...(quota ? { quota } : {}),
    };
  }

  private cancelAuthSession() {
    const session: {
      proc: ChildProcess;
      timer: ReturnType<typeof setTimeout>;
      done: Promise<void>;
      cleanup: () => void;
      cancelled: boolean;
    } | null = this.authSession;
    if (!session) return;
    session.cancelled = true;
    clearTimeout(session.timer);
    try {
      session.proc.stdin?.end();
    } catch {}
    if (session.proc.exitCode === null && session.proc.signalCode === null) {
      try {
        session.proc.kill();
      } catch {}
    }
    this.authSession = null;
    this.authPending = null;
    this.authUrl = null;
    this.authNeedsCode = false;
  }

  async changeAuth(
    action: "authenticate" | "sign-out" | "cancel" | "submit-code",
    code?: string,
  ): Promise<AntigravityAccountStatus> {
    if (action === "cancel") {
      this.cancelAuthSession();
      this.authError = null;
      return this.accountStatus(false);
    }
    if (action === "submit-code") {
      const session: {
        proc: ChildProcess;
        timer: ReturnType<typeof setTimeout>;
        done: Promise<void>;
        cleanup: () => void;
        cancelled: boolean;
      } | null = this.authSession;
      if (!session || !session.proc.stdin || session.proc.stdin.destroyed) {
        throw new DomainError("No active Google sign-in session. Click Sign in with Google first.", "invalid");
      }
      const trimmed: string = (code ?? "").trim();
      if (!trimmed) throw new DomainError("Paste the authorization code or callback URL from Google.", "invalid");
      this.authNeedsCode = false;
      this.authError = null;
      session.proc.stdin.write(trimmed + "\n");
      session.proc.stdin.end();
      await Promise.race([
        session.done,
        new Promise<void>((_, reject) =>
          setTimeout(() => reject(new Error("Timed out waiting for Antigravity to verify the code.")), 45_000),
        ),
      ]).catch((err) => {
        this.authError = err instanceof Error ? err.message : String(err);
        this.cancelAuthSession();
      });
      this.accountCache = null;
      return this.accountStatus(true);
    }
    if (this.authMode !== "oauth") {
      throw new DomainError("Switch to OAuth mode to sign in or sign out of your Google account.", "invalid");
    }
    if (this.batchRunning) {
      throw new DomainError("Stop the active watermark job before changing Antigravity sign-in.", "conflict");
    }
    const exe: string | null = findAgyExecutable();
    if (!exe) throw new DomainError("Antigravity CLI (agy) was not found on PATH.", "unavailable");

    if (action === "sign-out") {
      this.cancelAuthSession();
      this.authPending = "sign-out";
      this.authError = null;
      const envSetup: import("./model/acp-env-setup").AcpEnvSetup = buildAcpEnv("oauth", "");
      try {
        const res: import("node:child_process").SpawnSyncReturns<string> = spawnBinSync(exe, ["logout"], {
          env: envSetup.env,
          encoding: "utf8",
          timeout: 30_000,
          windowsHide: true,
        });
        if (res.status !== 0) {
          const detail: string = sanitizeLogLine((res.stderr || res.stdout || "").trim()).slice(0, 200);
          this.authError = detail || "Antigravity sign-out failed.";
        }
      } finally {
        envSetup.cleanup();
        this.authPending = null;
        this.accountCache = null;
      }
      return this.accountStatus(true);
    }

    if (this.authSession) {
      return this.accountStatus(false);
    }
    this.authPending = "authenticate";
    this.authUrl = null;
    this.authNeedsCode = false;
    this.authError = null;

    const envSetup: import("./model/acp-env-setup").AcpEnvSetup = buildAcpEnv("oauth", "");
    let proc: ChildProcess;
    try {
      proc = spawnBin(exe, ["login", "--no-browser"], {
        env: envSetup.env,
        stdio: ["pipe", "pipe", "pipe"],
        windowsHide: true,
      });
    } catch (err) {
      envSetup.cleanup();
      this.authPending = null;
      throw new DomainError(`Could not start Antigravity login: ${(err as Error).message}`, "unavailable");
    }

    let resolveUrlReady!: () => void;
    const urlReady: Promise<void> = new Promise<void>((resolveReady) => {
      resolveUrlReady = resolveReady;
    });
    const outputTail: string[] = [];

    const session: {
      proc: ChildProcess;
      timer: NodeJS.Timeout;
      done: Promise<void>;
      cleanup: () => void;
      cancelled: boolean;
    } = {
      proc,
      timer: setTimeout(() => {
        if (!session.cancelled) {
          this.authError = "Google sign-in timed out after 5 minutes. Click Sign in with Google to try again.";
          this.cancelAuthSession();
        }
      }, 300_000),
      done: Promise.resolve(),
      cleanup: envSetup.cleanup,
      cancelled: false,
    };

    const onLine: (line: string) => void = (line: string) => {
      const clean: string = sanitizeLogLine(line).trim();
      if (clean) {
        outputTail.push(clean);
        if (outputTail.length > 10) outputTail.shift();
      }
      const url: string | null = extractLoginUrl(line);
      if (url && !this.authUrl) {
        this.authUrl = url;
        this.authNeedsCode = true;
        resolveUrlReady();
      }
    };
    createInterface({ input: proc.stdout! }).on("line", onLine);
    createInterface({ input: proc.stderr! }).on("line", onLine);

    session.done = new Promise<void>((resolveDone) => {
      proc.on("error", (err) => {
        clearTimeout(session.timer);
        if (!session.cancelled) this.authError = err.message;
        envSetup.cleanup();
        if (this.authSession === session) {
          this.authSession = null;
          this.authPending = null;
          this.authUrl = null;
          this.authNeedsCode = false;
        }
        resolveUrlReady();
        resolveDone();
      });
      proc.on("exit", (codeExit) => {
        clearTimeout(session.timer);
        if (!session.cancelled && codeExit !== 0) {
          const msg: string = outputTail
            .filter((line) => !/^W\d{4}\s/.test(line) && !/^https:\/\/accounts\.google\.com/.test(line))
            .slice(-2)
            .join(" ");
          this.authError = msg || "Antigravity sign-in failed. Check the pasted authorization code and try again.";
        }
        envSetup.cleanup();
        if (this.authSession === session) {
          this.authSession = null;
          this.authPending = null;
          this.authUrl = null;
          this.authNeedsCode = false;
        }
        this.accountCache = null;
        resolveUrlReady();
        resolveDone();
      });
    });

    this.authSession = session;
    await Promise.race([urlReady, new Promise<void>((resolveWait) => setTimeout(resolveWait, 8_000))]);
    return this.accountStatus(false);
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
      effort: entry.effort,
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
      fetchingUrl: this.fetchingUrl,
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

  private createEntry(id: string, folder: string, filePath: string, media: WatermarkMediaInfo): QueueEntry {
    const thumbPath: string | null = buildThumbnail(filePath, media.kind, join(folder, "thumb.jpg"), media.durationSec);
    const entry: QueueEntry = {
      id,
      folder,
      sourcePath: filePath,
      thumbPath,
      outputPath: null,
      media,
      status: WatermarkItemStatus.READY,
      model: null,
      scriptId: null,
      scriptVersion: null,
      effort: null,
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
      const entry: QueueEntry = this.createEntry(id, folder, target, {
        name: filename,
        kind: info.kind,
        mime: info.mime,
        bytes: bytes.byteLength,
        width: meta.width,
        height: meta.height,
        durationSec: meta.durationSec,
        sourceUrl: null,
      });
      return this.toView(entry);
    } catch (err) {
      safeRm(folder);
      throw err;
    } finally {
      this.uploadingCount -= 1;
    }
  }

  async fetchFromUrl(url: string): Promise<WatermarkItemView> {
    if (this.fetchingUrl) {
      throw new DomainError("Another URL download is already in progress.", "conflict");
    }
    this.fetchingUrl = true;
    const id: string = randomId(10);
    const folder: string = join(this.uploadsDir, id);
    mkdirSync(folder, { recursive: true });
    try {
      const response: Response = await this.http(url, { redirect: "follow", headers: { "User-Agent": "Mozilla/5.0" } });
      if (!response.ok) throw new DomainError(`Could not fetch URL (HTTP ${response.status}).`, "invalid");
      const contentType: string = response.headers.get("content-type") ?? "";
      const directExt: string | null = extFromContentType(contentType);
      if (directExt) {
        const contentLength: number = Number(response.headers.get("content-length") ?? "0");
        if (contentLength > MAX_URL_BYTES) throw new DomainError("Remote file exceeds the 500 MB limit.", "invalid");
        const buffer: Uint8Array<ArrayBuffer> = new Uint8Array(await response.arrayBuffer());
        if (!buffer.byteLength) throw new DomainError("Remote URL returned an empty file.", "invalid");
        if (buffer.byteLength > MAX_URL_BYTES)
          throw new DomainError("Remote file exceeds the 500 MB limit.", "invalid");
        const name: string = filenameFromUrl(response.url || url, directExt);
        return this.stageDownloaded(id, folder, name, buffer, url);
      }

      const ytdlp: { cmd: string; prefix: string[] } | null = findYtDlpCommand();
      if (ytdlp) {
        await response.body?.cancel().catch(() => {});
        const downloaded: string = await this.downloadWithYtDlp(ytdlp, url, folder);
        const info: { kind: WatermarkMediaKind; ext: string; mime: string } | null = classifyWatermarkMedia(downloaded);
        if (!info) throw new DomainError("Downloaded media format is not supported.", "invalid");
        const meta: ProbeMeta = probeMedia(downloaded);
        const size: number = statSync(downloaded).size;
        const entry: QueueEntry = this.createEntry(id, folder, downloaded, {
          name: downloaded.replace(/\\/g, "/").split("/").pop() ?? "video.mp4",
          kind: info.kind,
          mime: info.mime,
          bytes: size,
          width: meta.width,
          height: meta.height,
          durationSec: meta.durationSec,
          sourceUrl: url,
        });
        return this.toView(entry);
      }

      if (contentType.toLowerCase().includes("text/html")) {
        const html: string = (await response.text()).slice(0, 250_000);
        const mediaUrl: string | null = extractOgMediaUrl(html, response.url || url);
        if (mediaUrl) {
          const mediaResponse: Response = await this.http(mediaUrl, {
            redirect: "follow",
            headers: { "User-Agent": "Mozilla/5.0" },
          });
          const mediaExt: string | null = mediaResponse.ok
            ? extFromContentType(mediaResponse.headers.get("content-type") ?? "")
            : null;
          if (mediaResponse.ok && mediaExt) {
            const buffer: Uint8Array<ArrayBuffer> = new Uint8Array(await mediaResponse.arrayBuffer());
            if (buffer.byteLength > 0 && buffer.byteLength <= MAX_URL_BYTES) {
              const name: string = filenameFromUrl(mediaResponse.url || mediaUrl, mediaExt);
              return this.stageDownloaded(id, folder, name, buffer, url);
            }
          }
        }
      }
      throw new DomainError(
        "This URL is a web page (e.g. YouTube/Facebook). Install yt-dlp so the local server can download it: npm run watermark:setup",
        "invalid",
      );
    } catch (err) {
      safeRm(folder);
      throw err;
    } finally {
      this.fetchingUrl = false;
    }
  }

  private stageDownloaded(
    id: string,
    folder: string,
    name: string,
    buffer: Uint8Array,
    sourceUrl: string,
  ): WatermarkItemView {
    const info: { kind: WatermarkMediaKind; ext: string; mime: string } | null = classifyWatermarkMedia(name);
    if (!info) throw new DomainError("Remote file is not a supported video or image.", "invalid");
    const target: string = join(folder, name);
    writeFileSync(target, buffer);
    const meta: ProbeMeta = probeMedia(target);
    const entry: QueueEntry = this.createEntry(id, folder, target, {
      name,
      kind: info.kind,
      mime: info.mime,
      bytes: buffer.byteLength,
      width: meta.width,
      height: meta.height,
      durationSec: meta.durationSec,
      sourceUrl,
    });
    return this.toView(entry);
  }

  private downloadWithYtDlp(ytdlp: { cmd: string; prefix: string[] }, url: string, folder: string): Promise<string> {
    return new Promise((resolveDownload, rejectDownload) => {
      const ffmpeg: string | null = whichBin("ffmpeg");
      const args: string[] = [
        ...ytdlp.prefix,
        "--no-playlist",
        "--no-warnings",
        "--max-filesize",
        "500M",
        "-f",
        "bv*[ext=mp4]+ba[ext=m4a]/b[ext=mp4]/bv*+ba/b",
        "--merge-output-format",
        "mp4",
        ...(ffmpeg ? ["--ffmpeg-location", resolve(ffmpeg, "..")] : []),
        "-o",
        join(folder, "%(title).80B.%(ext)s"),
        "--",
        url,
      ];
      const proc: ChildProcess = spawnBin(ytdlp.cmd, args, { windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
      let stderr: string = "";
      proc.stderr?.on("data", (chunk) => {
        stderr += String(chunk);
      });
      const timer: NodeJS.Timeout = setTimeout(() => {
        try {
          proc.kill("SIGKILL");
        } catch {}
        rejectDownload(new DomainError("Downloading from URL timed out.", "invalid"));
      }, 180_000);
      proc.on("error", (error) => {
        clearTimeout(timer);
        rejectDownload(new DomainError(`yt-dlp failed: ${error.message}`, "invalid"));
      });
      proc.on("exit", (code) => {
        clearTimeout(timer);
        if (code !== 0) {
          const msg: string = stderr
            .split(/\r?\n/)
            .map((line) => line.trim())
            .filter(Boolean)
            .slice(-2)
            .join(" ");
          return rejectDownload(new DomainError(msg || "yt-dlp could not download this URL.", "invalid"));
        }
        const files: string[] = readdirSync(folder)
          .filter((file) => {
            if (file === "thumb.jpg") return false;
            const fileExt: string = extname(file).toLowerCase();
            return VIDEO_EXTENSIONS.has(fileExt) || IMAGE_EXTENSIONS.has(fileExt);
          })
          .map((file) => join(folder, file))
          .sort((firstPath, secondPath) => statSync(secondPath).size - statSync(firstPath).size);
        if (!files[0])
          return rejectDownload(new DomainError("yt-dlp did not produce a supported video or image file.", "invalid"));
        resolveDownload(files[0]);
      });
    });
  }

  async removeItem(itemId: string): Promise<void> {
    const index: number = this.items.findIndex((item) => item.id === itemId);
    if (index < 0) throw new DomainError("Media item not found.", "not_found");
    const entry: QueueEntry = this.items[index]!;
    if (entry.status === WatermarkItemStatus.RUNNING) {
      throw new DomainError("Stop processing before removing the currently running item.", "conflict");
    }
    this.items.splice(index, 1);
    safeRm(entry.folder);
    safeRm(join(this.outputsDir, entry.id));
    safeRm(join(this.workDir, entry.id));
  }

  async reorderItems(ids: string[]): Promise<WatermarkItemView[]> {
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
    return this.items.map((entry) => this.toView(entry));
  }

  async start(options: WatermarkRunOptions, itemId?: string): Promise<{ started: true; count: number }> {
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
      if (entry.status !== WatermarkItemStatus.CANCELLED)
        throw new DomainError("Only stopped items can be retried.", "conflict");
      targets = [entry];
    } else {
      if (!this.items.length) {
        throw new DomainError("Upload a video/image or fetch a URL first.", "invalid");
      }
      targets = this.items.filter((entry) => canStartWatermarkItem(entry.status) && existsSync(entry.sourcePath));
      if (!targets.length) {
        throw new DomainError("No ready, failed, or stopped media with an available source file.", "invalid");
      }
    }

    for (const entry of targets) {
      entry.status = WatermarkItemStatus.QUEUED;
      entry.model = "model" in options ? options.model : null;
      entry.scriptId = scriptId;
      entry.scriptVersion = selectedScript?.version ?? null;
      entry.effort = "model" in options ? (options.effort ?? null) : null;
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
    const { model, effort, scriptId, scriptVersion }: QueueEntry = entry;
    const initialScript: CustomWatermarkScript | undefined = scriptId
      ? getCustomWatermarkScript(scriptId, this.repoRoot, scriptVersion ?? undefined)
      : undefined;
    const runFolder: string = join(this.workDir, entry.id);
    const outExt: string = entry.media.kind === "video" ? ".mp4" : extname(entry.media.name).toLowerCase() || ".png";
    const stem: string = entry.media.name.replace(/\.[^.]+$/, "");
    const outName: string = `${stem}_clean${outExt}`;
    const outPath: string = join(this.outputsDir, entry.id, outName);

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
    entry.logs = [
      initialScript
        ? entry.phase
        : `Starting watermark removal with Antigravity (${model}${effort ? ` · ${effort}` : ""})…`,
    ];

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
        const match: import("./model/watermark-classification-match").WatermarkClassificationMatch | null =
          await classifyFn({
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
            this.setPhase(entry, "Starting Antigravity session");
            entry.logs.push(`PHASE User declined static script (${match.script.name}) — continuing AI session`);
          }
        } else {
          this.setPhase(entry, "Starting Antigravity session");
          entry.logs.push("PHASE No existing static script matched — continuing AI session");
        }

        if (useStaticScript) {
          await runStaticScript(useStaticScript);
        } else {
          const onOutputReady: () => void = () => {
            entry.abort = null;
            entry.progress = 99;
            this.setPhase(entry, "Finalizing output and clearing Antigravity context");
            entry.logs.push(`PHASE ${entry.phase}`);
          };
          const repairResult: void | AntigravityRemovalResult = this.options.generalRepairFn
            ? await this.options.generalRepairFn({
                sourcePath: entry.sourcePath,
                kind: entry.media.kind,
                outputPath: outPath,
                workDir: runFolder,
                model: entry.model!,
                effort: entry.effort,
                signal: controller.signal,
                onPhase: (phase) => this.setPhase(entry, phase),
                onLog: (line) => entry.logs.push(line),
                onOutputReady,
              })
            : await this.runGeneralRepair(entry, runFolder, outPath, controller.signal, onOutputReady);

          // Feature #2: For a novel watermark type, auto-export a reusable static script in the local script registry.
          if (!match) {
            try {
              const exported: import("./model/auto-export-script-result").AutoExportScriptResult = await exportScriptFn(
                {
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
                },
              );
              if (exported.exported && exported.script) {
                entry.exportedScript = {
                  id: exported.script.id,
                  name: exported.script.name,
                  scriptFile: exported.script.scriptFile,
                };
              }
            } catch (exportErr) {
              if (controller.signal.aborted) throw exportErr;
              const em: string = exportErr instanceof Error ? exportErr.message : String(exportErr);
              entry.logs.push(`Auto-export warning: ${sanitizeLogLine(em)}`);
            }
          } else {
            // Prepare a verified version after the user chooses AI over a matched script.
            try {
              const prepared: import("./model/prepared-watermark-script").PreparedWatermarkScript =
                await prepareScriptFn({
                  sourcePath: entry.sourcePath,
                  cleanPath: outPath,
                  kind: entry.media.kind,
                  workDir: runFolder,
                  mediaSize: { width: entry.media.width, height: entry.media.height },
                  nameHint: repairResult?.agentSummary || entry.media.name,
                  nameOverride: match.script.name,
                  targetVersion:
                    (getCustomWatermarkScript(match.script.id, this.repoRoot)?.version ?? match.script.version ?? 1) +
                    1,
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
              const em: string = prepErr instanceof Error ? prepErr.message : String(prepErr);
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
      const outStats: import("node:fs").Stats = statSync(outPath);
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
      const msg: string = err instanceof Error ? err.message : String(err);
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
    }
  }

  private async runGeneralRepair(
    entry: QueueEntry,
    runFolder: string,
    outPath: string,
    signal: AbortSignal,
    onOutputReady: () => void,
  ): Promise<AntigravityRemovalResult | void> {
    let refs: { path: string; mime: string }[] = [];
    if (entry.media.kind === "video") {
      this.setPhase(entry, "Extracting video preview frames");
      entry.logs.push("PHASE Extracting video preview frames for Antigravity");
      const sheet: string = join(runFolder, "source-overview.jpg");
      buildVideoContactSheet(entry.sourcePath, sheet, entry.media.durationSec);
      refs = [{ path: sheet, mime: "image/jpeg" }];
    } else {
      this.setPhase(entry, "Preparing image for Antigravity");
      entry.logs.push("PHASE Preparing image for Antigravity");
      refs = [prepareImageReference(entry.sourcePath, join(runFolder, "source-preview.jpg"))];
    }

    const frameSize: { width: number; height: number } | null =
      entry.media.width && entry.media.height ? { width: entry.media.width, height: entry.media.height } : null;
    return runAntigravityRemoval({
      sourcePath: entry.sourcePath,
      kind: entry.media.kind,
      outputPath: outPath,
      authMode: this.authMode,
      apiKey: this.apiKey,
      model: entry.model!,
      effort: entry.effort,
      referenceImages: refs,
      frameSize,
      signal,
      onPhase: (phase) => this.setPhase(entry, phase),
      onOutputReady,
      onLog: (line) => {
        entry.logs.push(line);
        const progressMatch: RegExpExecArray | null = /^PROGRESS\s+(\d+)\s+(.+)$/.exec(line);
        const nextProgress: number = progressMatch ? Math.min(98, Number(progressMatch[1])) : 0;
        if (progressMatch?.[2] && nextProgress >= (entry.progress ?? 0)) {
          entry.progress = nextProgress;
          this.setPhase(entry, progressMatch[2]);
        }
      },
      validateOutput: (candidatePath) => {
        try {
          const probed: ProbeMeta = probeMedia(candidatePath);
          if (!frameSize) return true;
          return probed.width === frameSize.width && probed.height === frameSize.height;
        } catch {
          return false;
        }
      },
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
