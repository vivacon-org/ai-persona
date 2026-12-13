import { canStartWatermarkItem, WatermarkItemStatus } from "../domain/types";
import { spawnSync, type ChildProcess } from "node:child_process";
import { existsSync, mkdirSync, openSync, closeSync, readFileSync, readSync, readdirSync, renameSync, statSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { extname, join, resolve } from "node:path";
import { createInterface } from "node:readline";
import { DomainError } from "../../shared/domain/valueobject/domain-error";
import type { AntigravityAccountStatus, AntigravityAuthMode, WatermarkItemView, WatermarkMediaInfo, WatermarkMediaKind, WatermarkMediaSlice, WatermarkMode, WatermarkRunOptions, WatermarkRunner, WatermarkStatusView } from "../domain/types";
import { CUSTOM_WATERMARK_STEP_PREFIX, findCustomWatermarkScript } from "../domain/custom-scripts";
import { runCustomWatermarkScript } from "./custom-runner-node";
import { classifyWatermarkMedia, VIDEO_EXTENSIONS, IMAGE_EXTENSIONS, WATERMARK_MIME } from "../domain/service";
import { buildAcpEnv, extractLoginUrl, findAgyExecutable, findPythonExecutable, randomId, readAntigravityModels, readAntigravityQuota, runAntigravityRemoval, safeRm, sanitizeLogLine, spawnBin, spawnBinSync, whichBin } from "./acp";
import type { ProbeMeta } from "./model/probe-meta";
import type { QueueEntry } from "./model/queue-entry";

const MAX_URL_BYTES = 500 * 1024 * 1024;
const ACCOUNT_CACHE_MS = 30_000;
const LOG_PAGE_SIZE = 1000;

function probeMedia(filePath: string): ProbeMeta {
  const ffprobe = whichBin("ffprobe");
  if (!ffprobe) return { width: null, height: null, durationSec: null };
  const result = spawnSync(ffprobe, [
    "-v", "error",
    "-select_streams", "v:0",
    "-show_entries", "stream=width,height,duration:format=duration",
    "-of", "json",
    filePath,
  ], { encoding: "utf8", timeout: 15_000, windowsHide: true });
  if (result.status !== 0 || !result.stdout) throw new DomainError("Could not read video or image metadata with ffprobe.", "invalid");
  const data = JSON.parse(result.stdout) as {
    streams?: Array<{ width?: number; height?: number; duration?: string }>;
    format?: { duration?: string };
  };
  const stream = data.streams?.[0];
  if (!stream || !stream.width || !stream.height) throw new DomainError("This file does not contain a valid video or image stream.", "invalid");
  const rawDuration = stream.duration ?? data.format?.duration;
  const parsedDuration = rawDuration && Number.isFinite(Number(rawDuration)) && Number(rawDuration) > 0 ? Number(rawDuration) : null;
  return { width: Number(stream.width), height: Number(stream.height), durationSec: parsedDuration };
}

function buildThumbnail(sourcePath: string, kind: WatermarkMediaKind, outPath: string, durationSec: number | null): string | null {
  const ffmpeg = whichBin("ffmpeg");
  if (!ffmpeg) return kind === "image" ? sourcePath : null;
  if (kind === "video") {
    const seek = durationSec && durationSec > 1.2 ? "0.5" : "0";
    const result = spawnSync(ffmpeg, [
      "-nostdin", "-v", "error", "-y",
      "-ss", seek,
      "-i", sourcePath,
      "-frames:v", "1",
      "-vf", "scale=240:-2:force_original_aspect_ratio=decrease",
      "-q:v", "5",
      outPath,
    ], { encoding: "utf8", timeout: 20_000, windowsHide: true });
    if (result.status === 0 && existsSync(outPath) && statSync(outPath).size > 0) return outPath;
    // Fallback to very first frame
    const fallbackResult = spawnSync(ffmpeg, [
      "-nostdin", "-v", "error", "-y",
      "-i", sourcePath,
      "-frames:v", "1",
      "-vf", "scale=240:-2:force_original_aspect_ratio=decrease",
      "-q:v", "5",
      outPath,
    ], { encoding: "utf8", timeout: 20_000, windowsHide: true });
    if (fallbackResult.status === 0 && existsSync(outPath) && statSync(outPath).size > 0) return outPath;
    return null;
  }
  const result = spawnSync(ffmpeg, [
    "-nostdin", "-v", "error", "-y",
    "-i", sourcePath,
    "-vf", "scale=240:-2:force_original_aspect_ratio=decrease",
    "-q:v", "5",
    outPath,
  ], { encoding: "utf8", timeout: 15_000, windowsHide: true });
  if (result.status === 0 && existsSync(outPath) && statSync(outPath).size > 0) return outPath;
  return sourcePath;
}

function buildVideoContactSheet(videoPath: string, outPath: string, durationSec: number | null): void {
  const ffmpeg = whichBin("ffmpeg");
  if (!ffmpeg) throw new Error("ffmpeg was not found on PATH.");
  const duration = durationSec && durationSec > 0.2 ? durationSec : 5;
  const fpsFilter = Math.max(0.1, 6 / duration);
  const videoFilter = `fps=${fpsFilter.toFixed(4)},scale=420:-2:force_original_aspect_ratio=decrease,pad=420:ceil(ih/2)*2:(ow-iw)/2:0:black,tile=3x2`;
  const result = spawnSync(ffmpeg, [
    "-nostdin", "-v", "error", "-y",
    "-i", videoPath,
    "-vf", videoFilter,
    "-frames:v", "1",
    "-q:v", "4",
    outPath,
  ], { encoding: "utf8", timeout: 60_000, windowsHide: true });
  if (result.status !== 0 || !existsSync(outPath) || statSync(outPath).size === 0) {
    const fallbackResult = spawnSync(ffmpeg, [
      "-nostdin", "-v", "error", "-y",
      "-i", videoPath,
      "-vf", "scale=960:-2:force_original_aspect_ratio=decrease",
      "-frames:v", "1",
      "-q:v", "4",
      outPath,
    ], { encoding: "utf8", timeout: 30_000, windowsHide: true });
    if (fallbackResult.status !== 0 || !existsSync(outPath) || statSync(outPath).size === 0) {
      throw new Error("FFmpeg could not extract preview frames from the video.");
    }
  }
}

function prepareImageReference(imagePath: string, outPath: string): { path: string; mime: string } {
  const ext = extname(imagePath).toLowerCase();
  const size = statSync(imagePath).size;
  if (size <= 4 * 1024 * 1024 && (ext === ".jpg" || ext === ".jpeg" || ext === ".png" || ext === ".webp")) {
    return { path: imagePath, mime: WATERMARK_MIME[ext] ?? "image/jpeg" };
  }
  const ffmpeg = whichBin("ffmpeg");
  if (!ffmpeg) return { path: imagePath, mime: WATERMARK_MIME[ext] ?? "image/jpeg" };
  const result = spawnSync(ffmpeg, [
    "-nostdin", "-v", "error", "-y",
    "-i", imagePath,
    "-vf", "scale='min(1600,iw)':'min(1600,ih)':force_original_aspect_ratio=decrease",
    "-q:v", "3",
    outPath,
  ], { encoding: "utf8", timeout: 30_000, windowsHide: true });
  if (result.status === 0 && existsSync(outPath) && statSync(outPath).size > 0) {
    return { path: outPath, mime: "image/jpeg" };
  }
  return { path: imagePath, mime: WATERMARK_MIME[ext] ?? "image/jpeg" };
}

function extFromContentType(contentType: string): string | null {
  const base = (contentType.split(";")[0] ?? "").trim().toLowerCase();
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
    const parsedUrl = new URL(url);
    const segment = decodeURIComponent(parsedUrl.pathname.split("/").pop() ?? "").replace(/[<>:"|?*\x00-\x1f]/g, "_").trim();
    if (segment && classifyWatermarkMedia(segment)) return segment.slice(0, 120);
    const stem = (segment.replace(/\.[^.]+$/, "") || parsedUrl.hostname.replace(/[^a-z0-9.-]/gi, "_") || "media").slice(0, 80);
    return stem + fallbackExt;
  } catch {
    return "media" + fallbackExt;
  }
}

function findYtDlpCommand(): { cmd: string; prefix: string[] } | null {
  if (process.env.YTDLP_PATH && existsSync(process.env.YTDLP_PATH)) {
    return { cmd: process.env.YTDLP_PATH, prefix: [] };
  }
  const bin = whichBin("yt-dlp");
  if (bin) return { cmd: bin, prefix: [] };
  if (process.platform === "win32") {
    const home = homedir();
    const candidates = [
      join(home, "AppData", "Local", "Microsoft", "WinGet", "Links", "yt-dlp.exe"),
      join(home, "AppData", "Roaming", "Python", "Python312", "Scripts", "yt-dlp.exe"),
      "C:\\Python312\\Scripts\\yt-dlp.exe",
    ];
    for (const candidate of candidates) {
      if (existsSync(candidate)) return { cmd: candidate, prefix: [] };
    }
  }
  const pythonExe = findPythonExecutable();
  if (pythonExe) {
    const check = spawnSync(pythonExe, ["-m", "yt_dlp", "--version"], { encoding: "utf8", timeout: 5_000, windowsHide: true });
    if (check.status === 0) return { cmd: pythonExe, prefix: ["-m", "yt_dlp"] };
  }
  return null;
}

function extractOgMediaUrl(html: string, baseUrl: string): string | null {
  const patterns = [
    /<meta[^>]+property=["']og:video(?::secure_url|:url)?["'][^>]+content=["']([^"']+)["']/i,
    /<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:video(?::secure_url|:url)?["']/i,
    /<meta[^>]+property=["']og:image(?::secure_url|:url)?["'][^>]+content=["']([^"']+)["']/i,
    /<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:image(?::secure_url|:url)?["']/i,
  ];
  for (const pattern of patterns) {
    const match = pattern.exec(html);
    if (!match?.[1]) continue;
    try {
      const resolved = new URL(match[1].replace(/&amp;/g, "&"), baseUrl);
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
  private batchRunning = false;
  private batchCancel = false;
  private activeItemId: string | null = null;
  private uploadingCount = 0;
  private fetchingUrl = false;

  private accountCache: { data: AntigravityAccountStatus; at: number } | null = null;
  private accountRefresh: Promise<AntigravityAccountStatus> | null = null;
  private authPending: "authenticate" | "sign-out" | null = null;
  private authUrl: string | null = null;
  private authNeedsCode = false;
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

  private loadAuthMode(): AntigravityAuthMode {
    try {
      if (existsSync(this.modeFile)) {
        const parsed = JSON.parse(readFileSync(this.modeFile, "utf8")) as { mode?: string };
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
      const mode = this.authMode;
      this.accountRefresh = this.probeAccount(mode).finally(() => { this.accountRefresh = null; });
    }
    const fresh = await this.accountRefresh;
    if (fresh.authMode === this.authMode) {
      this.accountCache = { data: fresh, at: Date.now() };
    }
    return this.decorateAccount(fresh);
  }

  private async probeAccount(mode: AntigravityAuthMode): Promise<AntigravityAccountStatus> {
    const apiKeySet = Boolean(this.apiKey.trim());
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
    const exe = findAgyExecutable();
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
    let blocked = "";
    try {
      models = await readAntigravityModels(mode, this.apiKey);
      if (!models.length) blocked = "Antigravity did not report any models for this account.";
    } catch (err) {
      blocked = err instanceof Error ? err.message : String(err);
    }
    const available = models.length > 0;
    const quota = mode === "oauth" ? readAntigravityQuota() : undefined;
    const authenticated = mode === "api-key" ? available : (available || Boolean(quota?.groups?.length));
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
    const session = this.authSession;
    if (!session) return;
    session.cancelled = true;
    clearTimeout(session.timer);
    try { session.proc.stdin?.end(); } catch {}
    if (session.proc.exitCode === null && session.proc.signalCode === null) {
      try { session.proc.kill(); } catch {}
    }
    this.authSession = null;
    this.authPending = null;
    this.authUrl = null;
    this.authNeedsCode = false;
  }

  async changeAuth(action: "authenticate" | "sign-out" | "cancel" | "submit-code", code?: string): Promise<AntigravityAccountStatus> {
    if (action === "cancel") {
      this.cancelAuthSession();
      this.authError = null;
      return this.accountStatus(false);
    }
    if (action === "submit-code") {
      const session = this.authSession;
      if (!session || !session.proc.stdin || session.proc.stdin.destroyed) {
        throw new DomainError("No active Google sign-in session. Click Sign in with Google first.", "invalid");
      }
      const trimmed = (code ?? "").trim();
      if (!trimmed) throw new DomainError("Paste the authorization code or callback URL from Google.", "invalid");
      this.authNeedsCode = false;
      this.authError = null;
      session.proc.stdin.write(trimmed + "\n");
      session.proc.stdin.end();
      await Promise.race([
        session.done,
        new Promise<void>((_, reject) => setTimeout(() => reject(new Error("Timed out waiting for Antigravity to verify the code.")), 45_000)),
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
    const exe = findAgyExecutable();
    if (!exe) throw new DomainError("Antigravity CLI (agy) was not found on PATH.", "unavailable");

    if (action === "sign-out") {
      this.cancelAuthSession();
      this.authPending = "sign-out";
      this.authError = null;
      const envSetup = buildAcpEnv("oauth", "");
      try {
        const res = spawnBinSync(exe, ["logout"], { env: envSetup.env, encoding: "utf8", timeout: 30_000, windowsHide: true });
        if (res.status !== 0) {
          const detail = sanitizeLogLine((res.stderr || res.stdout || "").trim()).slice(0, 200);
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

    const envSetup = buildAcpEnv("oauth", "");
    let proc: ChildProcess;
    try {
      proc = spawnBin(exe, ["login", "--no-browser"], {
        env: envSetup.env, stdio: ["pipe", "pipe", "pipe"], windowsHide: true,
      });
    } catch (err) {
      envSetup.cleanup();
      this.authPending = null;
      throw new DomainError(`Could not start Antigravity login: ${(err as Error).message}`, "unavailable");
    }

    let resolveUrlReady!: () => void;
    const urlReady = new Promise<void>((resolveReady) => { resolveUrlReady = resolveReady; });
    const outputTail: string[] = [];

    const session = {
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

    const onLine = (line: string) => {
      const clean = sanitizeLogLine(line).trim();
      if (clean) {
        outputTail.push(clean);
        if (outputTail.length > 10) outputTail.shift();
      }
      const url = extractLoginUrl(line);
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
          const msg = outputTail.filter((line) => !/^W\d{4}\s/.test(line) && !/^https:\/\/accounts\.google\.com/.test(line)).slice(-2).join(" ");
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
      effort: entry.effort,
      started: entry.started,
      finished: entry.finished,
      deadline: entry.deadline,
      phase: entry.phase,
      progress: entry.progress,
      cancel: entry.cancel,
      error: entry.error,
      logCount: entry.logs.length,
      result: entry.result,
    };
  }

  async status(itemId?: string, logOffset = 0): Promise<WatermarkStatusView> {
    const target =
      (itemId ? this.items.find((item) => item.id === itemId) : null) ??
      (this.activeItemId ? this.items.find((item) => item.id === this.activeItemId) : null) ??
      this.items[0] ??
      null;

    let logs: string[] = [];
    let start = 0;
    let logNext = 0;
    let logMore = false;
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
      logsItemId: target?.id ?? null,
      logs,
      logOffset: start,
      logNext,
      logMore,
    };
  }

  private createEntry(id: string, folder: string, filePath: string, media: WatermarkMediaInfo): QueueEntry {
    const thumbPath = buildThumbnail(filePath, media.kind, join(folder, "thumb.jpg"), media.durationSec);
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
      effort: null,
      minutes: null,
      started: null,
      finished: null,
      deadline: 0,
      phase: "Ready",
      progress: null,
      cancel: false,
      error: null,
      logs: [],
      result: null,
      abort: null,
    };
    this.items.push(entry);
    return entry;
  }

  async uploadFile(filename: string, bytes: Uint8Array): Promise<WatermarkItemView> {
    const info = classifyWatermarkMedia(filename);
    if (!info) throw new DomainError("Unsupported file type.", "invalid");
    this.uploadingCount += 1;
    const id = randomId(10);
    const folder = join(this.uploadsDir, id);
    try {
      mkdirSync(folder, { recursive: true });
      const target = join(folder, filename);
      writeFileSync(target, bytes);
      const meta = probeMedia(target);
      const entry = this.createEntry(id, folder, target, {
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
    const id = randomId(10);
    const folder = join(this.uploadsDir, id);
    mkdirSync(folder, { recursive: true });
    try {
      const response = await this.http(url, { redirect: "follow", headers: { "User-Agent": "Mozilla/5.0" } });
      if (!response.ok) throw new DomainError(`Could not fetch URL (HTTP ${response.status}).`, "invalid");
      const contentType = response.headers.get("content-type") ?? "";
      const directExt = extFromContentType(contentType);
      if (directExt) {
        const contentLength = Number(response.headers.get("content-length") ?? "0");
        if (contentLength > MAX_URL_BYTES) throw new DomainError("Remote file exceeds the 500 MB limit.", "invalid");
        const buffer = new Uint8Array(await response.arrayBuffer());
        if (!buffer.byteLength) throw new DomainError("Remote URL returned an empty file.", "invalid");
        if (buffer.byteLength > MAX_URL_BYTES) throw new DomainError("Remote file exceeds the 500 MB limit.", "invalid");
        const name = filenameFromUrl(response.url || url, directExt);
        return this.stageDownloaded(id, folder, name, buffer, url);
      }

      const ytdlp = findYtDlpCommand();
      if (ytdlp) {
        await response.body?.cancel().catch(() => {});
        const downloaded = await this.downloadWithYtDlp(ytdlp, url, folder);
        const info = classifyWatermarkMedia(downloaded);
        if (!info) throw new DomainError("Downloaded media format is not supported.", "invalid");
        const meta = probeMedia(downloaded);
        const size = statSync(downloaded).size;
        const entry = this.createEntry(id, folder, downloaded, {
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
        const html = (await response.text()).slice(0, 250_000);
        const mediaUrl = extractOgMediaUrl(html, response.url || url);
        if (mediaUrl) {
          const mediaResponse = await this.http(mediaUrl, { redirect: "follow", headers: { "User-Agent": "Mozilla/5.0" } });
          const mediaExt = mediaResponse.ok ? extFromContentType(mediaResponse.headers.get("content-type") ?? "") : null;
          if (mediaResponse.ok && mediaExt) {
            const buffer = new Uint8Array(await mediaResponse.arrayBuffer());
            if (buffer.byteLength > 0 && buffer.byteLength <= MAX_URL_BYTES) {
              const name = filenameFromUrl(mediaResponse.url || mediaUrl, mediaExt);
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

  private stageDownloaded(id: string, folder: string, name: string, buffer: Uint8Array, sourceUrl: string): WatermarkItemView {
    const info = classifyWatermarkMedia(name);
    if (!info) throw new DomainError("Remote file is not a supported video or image.", "invalid");
    const target = join(folder, name);
    writeFileSync(target, buffer);
    const meta = probeMedia(target);
    const entry = this.createEntry(id, folder, target, {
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
      const ffmpeg = whichBin("ffmpeg");
      const args = [
        ...ytdlp.prefix,
        "--no-playlist",
        "--no-warnings",
        "--max-filesize", "500M",
        "-f", "bv*[ext=mp4]+ba[ext=m4a]/b[ext=mp4]/bv*+ba/b",
        "--merge-output-format", "mp4",
        ...(ffmpeg ? ["--ffmpeg-location", resolve(ffmpeg, "..")] : []),
        "-o", join(folder, "%(title).80B.%(ext)s"),
        "--", url,
      ];
      const proc = spawnBin(ytdlp.cmd, args, { windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
      let stderr = "";
      proc.stderr?.on("data", (chunk) => { stderr += String(chunk); });
      const timer = setTimeout(() => {
        try { proc.kill("SIGKILL"); } catch {}
        rejectDownload(new DomainError("Downloading from URL timed out.", "invalid"));
      }, 180_000);
      proc.on("error", (error) => { clearTimeout(timer); rejectDownload(new DomainError(`yt-dlp failed: ${error.message}`, "invalid")); });
      proc.on("exit", (code) => {
        clearTimeout(timer);
        if (code !== 0) {
          const msg = stderr.split(/\r?\n/).map((line) => line.trim()).filter(Boolean).slice(-2).join(" ");
          return rejectDownload(new DomainError(msg || "yt-dlp could not download this URL.", "invalid"));
        }
        const files = readdirSync(folder)
          .filter((file) => {
            if (file === "thumb.jpg") return false;
            const fileExt = extname(file).toLowerCase();
            return VIDEO_EXTENSIONS.has(fileExt) || IMAGE_EXTENSIONS.has(fileExt);
          })
          .map((file) => join(folder, file))
          .sort((firstPath, secondPath) => statSync(secondPath).size - statSync(firstPath).size);
        if (!files[0]) return rejectDownload(new DomainError("yt-dlp did not produce a supported video or image file.", "invalid"));
        resolveDownload(files[0]);
      });
    });
  }

  async removeItem(itemId: string): Promise<void> {
    const index = this.items.findIndex((item) => item.id === itemId);
    if (index < 0) throw new DomainError("Media item not found.", "not_found");
    const entry = this.items[index]!;
    if (entry.status === WatermarkItemStatus.RUNNING) {
      throw new DomainError("Stop processing before removing the currently running item.", "conflict");
    }
    this.items.splice(index, 1);
    safeRm(entry.folder);
    safeRm(join(this.outputsDir, entry.id));
    safeRm(join(this.workDir, entry.id));
  }

  async reorderItems(ids: string[]): Promise<WatermarkItemView[]> {
    const map = new Map(this.items.map((item) => [item.id, item]));
    const next: QueueEntry[] = [];
    const seen = new Set<string>();
    for (const id of ids) {
      const item = map.get(id);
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
    const scriptId = "scriptId" in options ? options.scriptId : null;
    if (this.mode === "custom" ? !scriptId || !findCustomWatermarkScript(scriptId) : scriptId !== null) {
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
      const entry = this.items.find((item) => item.id === itemId);
      if (!entry || !existsSync(entry.sourcePath)) throw new DomainError("Media item not found.", "not_found");
      if (entry.status !== WatermarkItemStatus.CANCELLED) throw new DomainError("Only stopped items can be retried.", "conflict");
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
      entry.effort = "model" in options ? options.effort ?? null : null;
      entry.minutes = options.minutes;
      entry.started = null;
      entry.finished = null;
      entry.deadline = 0;
      entry.phase = "Queued";
      entry.progress = null;
      entry.cancel = false;
      entry.error = null;
      entry.result = null;
      entry.outputPath = null;
      entry.logs = [];
      entry.abort = null;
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
        const next = this.items.find((entry) => entry.status === WatermarkItemStatus.QUEUED);
        if (!next) break;
        this.activeItemId = next.id;
        await this.runSingleItem(next);
      }
    } finally {
      for (const entry of this.items) {
        if (entry.status === WatermarkItemStatus.QUEUED) {
          entry.status = WatermarkItemStatus.READY;
          entry.phase = "Ready";
        }
      }
      this.activeItemId = null;
      this.batchRunning = false;
      this.batchCancel = false;
    }
  }

  private async runSingleItem(entry: QueueEntry): Promise<void> {
    const { model, effort, minutes, scriptId } = entry;
    const script = scriptId ? findCustomWatermarkScript(scriptId) : undefined;
    const runFolder = join(this.workDir, entry.id);
    const outExt = entry.media.kind === "video" ? ".mp4" : (extname(entry.media.name).toLowerCase() || ".png");
    const stem = entry.media.name.replace(/\.[^.]+$/, "");
    const outName = `${stem}_clean${outExt}`;
    const outPath = join(this.outputsDir, entry.id, outName);

    const now = Date.now();
    entry.status = WatermarkItemStatus.RUNNING;
    entry.started = now;
    entry.finished = null;
    entry.deadline = minutes !== null ? now + minutes * 60_000 : 0;
    entry.phase = script ? `Starting ${script.name} watermark script` : "Starting Antigravity session";
    entry.progress = null;
    entry.cancel = false;
    entry.error = null;
    const controller = new AbortController();
    entry.abort = controller;
    entry.logs = [
      script ? entry.phase : `Starting watermark removal with Antigravity (${model}${effort ? ` · ${effort}` : ""})…`,
    ];

    let deadlineTimer: ReturnType<typeof setTimeout> | null = null;
    if (entry.deadline > 0) {
      deadlineTimer = setTimeout(() => {
        if (entry.status === WatermarkItemStatus.RUNNING) {
          const message = "Time limit reached before watermark removal finished.";
          entry.logs.push(`ERROR: ${message}`);
          entry.abort?.abort(new Error(message));
        }
      }, Math.max(1000, entry.deadline - Date.now()));
    }

    try {
      mkdirSync(runFolder, { recursive: true });
      if (script) {
        const candidatePath = join(runFolder, `candidate${outExt}`);
        await runCustomWatermarkScript({
          scriptId: script.id,
          inputPath: entry.sourcePath,
          outputPath: candidatePath,
          workDir: runFolder,
          signal: controller.signal,
          onStep: (id, message) => {
            entry.phase = message;
            entry.logs.push(CUSTOM_WATERMARK_STEP_PREFIX + JSON.stringify({ id, message }));
          },
          onLog: (message) => entry.logs.push(message),
        });
        controller.signal.throwIfAborted();
        if (!statSync(candidatePath).size) throw new Error("The script produced an empty output.");
        mkdirSync(resolve(outPath, ".."), { recursive: true });
        renameSync(candidatePath, outPath);
      } else {
        await this.runGeneralRepair(entry, runFolder, outPath, controller.signal, () => {
          if (deadlineTimer) clearTimeout(deadlineTimer);
          entry.abort = null;
          entry.progress = 99;
          entry.phase = "Finalizing output and clearing Antigravity context";
          entry.logs.push(`PHASE ${entry.phase}`);
        });
      }

      controller.signal.throwIfAborted();
      const outStats = statSync(outPath);
      entry.outputPath = outPath;
      entry.result = {
        name: outName,
        kind: entry.media.kind,
        mime: WATERMARK_MIME[outExt] ?? entry.media.mime,
        bytes: outStats.size,
      };
      entry.progress = 100;
      entry.phase = "Complete";
      entry.status = WatermarkItemStatus.COMPLETED;
      entry.logs.push(`Remove watermark successfully · ${outName}`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (entry.cancel || this.batchCancel) {
        entry.status = WatermarkItemStatus.CANCELLED;
        entry.phase = "Stopped";
        entry.logs.push("Job stopped by user.");
      } else {
        entry.status = WatermarkItemStatus.FAILED;
        entry.phase = "Needs attention";
        entry.error = msg;
        entry.logs.push(`ERROR: ${msg}`);
      }
    } finally {
      if (deadlineTimer) clearTimeout(deadlineTimer);
      entry.finished = Date.now();
      entry.abort = null;
      safeRm(runFolder);
    }
  }

  private async runGeneralRepair(
    entry: QueueEntry, runFolder: string, outPath: string, signal: AbortSignal, onOutputReady: () => void,
  ): Promise<void> {
    let refs: { path: string; mime: string }[] = [];
    if (entry.media.kind === "video") {
      entry.phase = "Extracting video preview frames";
      entry.logs.push("PHASE Extracting video preview frames for Antigravity");
      const sheet = join(runFolder, "source-overview.jpg");
      buildVideoContactSheet(entry.sourcePath, sheet, entry.media.durationSec);
      refs = [{ path: sheet, mime: "image/jpeg" }];
    } else {
      entry.phase = "Preparing image for Antigravity";
      entry.logs.push("PHASE Preparing image for Antigravity");
      refs = [prepareImageReference(entry.sourcePath, join(runFolder, "source-preview.jpg"))];
    }

    const frameSize = entry.media.width && entry.media.height ? { width: entry.media.width, height: entry.media.height } : null;
    await runAntigravityRemoval({
      sourcePath: entry.sourcePath,
      kind: entry.media.kind,
      outputPath: outPath,
      authMode: this.authMode,
      apiKey: this.apiKey,
      model: entry.model!,
      effort: entry.effort,
      referenceImages: refs,
      frameSize,
      deadlineMs: entry.deadline,
      signal,
      onPhase: (phase) => { entry.phase = phase; },
      onOutputReady,
      onLog: (line) => {
        entry.logs.push(line);
        const progressMatch = /^PROGRESS\s+(\d+)\s+(.+)$/.exec(line);
        const nextProgress = progressMatch ? Math.min(98, Number(progressMatch[1])) : 0;
        if (progressMatch?.[2] && nextProgress >= (entry.progress ?? 0)) {
          entry.progress = nextProgress;
          entry.phase = progressMatch[2];
        }
      },
      validateOutput: (candidatePath) => {
        try {
          const probed = probeMedia(candidatePath);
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
    entry.logs.push("STOP REQUESTED: stopping watermark removal…");
    entry.abort.abort(new Error("Stopped by user."));
    return true;
  }

  async stop(itemId?: string): Promise<{ stopping: boolean }> {
    if (itemId !== undefined) {
      const entry = this.items.find((item) => item.id === itemId);
      if (!entry) throw new DomainError("Media item not found.", "not_found");
      if (entry.status === WatermarkItemStatus.QUEUED) {
        entry.status = WatermarkItemStatus.CANCELLED;
        entry.cancel = true;
        entry.phase = "Stopped";
        entry.finished = Date.now();
        entry.logs.push("Job stopped by user.");
        return { stopping: true };
      }
      if (entry.status !== WatermarkItemStatus.RUNNING) return { stopping: false };
      return { stopping: this.requestItemStop(entry) };
    }

    if (!this.batchRunning) return { stopping: false };
    this.batchCancel = true;
    const active = this.activeItemId ? this.items.find((item) => item.id === this.activeItemId) : null;
    if (active?.status === WatermarkItemStatus.RUNNING) this.requestItemStop(active);
    return { stopping: true };
  }

  async readThumb(itemId: string): Promise<{ bytes: Uint8Array; mime: string } | null> {
    const entry = this.items.find((item) => item.id === itemId);
    if (!entry?.thumbPath || !existsSync(entry.thumbPath)) return null;
    const ext = extname(entry.thumbPath).toLowerCase();
    return {
      bytes: new Uint8Array(readFileSync(entry.thumbPath)),
      mime: WATERMARK_MIME[ext] ?? "image/jpeg",
    };
  }

  async readMedia(itemId: string, which: "before" | "after", rangeHeader?: string | null): Promise<WatermarkMediaSlice | null> {
    const entry = this.items.find((item) => item.id === itemId);
    if (!entry) return null;
    const filePath = which === "before" ? entry.sourcePath : entry.outputPath;
    if (!filePath || !existsSync(filePath)) return null;

    const total = statSync(filePath).size;
    let start = 0;
    let end = total - 1;
    let partial = false;

    if (rangeHeader) {
      const rangeMatch = /^bytes=(\d*)-(\d*)$/.exec(rangeHeader.trim());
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

    const length = end - start + 1;
    const buffer = new Uint8Array(length);
    const fileDescriptor = openSync(filePath, "r");
    try {
      let read = 0;
      while (read < length) {
        const bytesRead = readSync(fileDescriptor, buffer, read, length - read, start + read);
        if (bytesRead <= 0) break;
        read += bytesRead;
      }
    } finally {
      closeSync(fileDescriptor);
    }

    const ext = extname(filePath).toLowerCase();
    const name = which === "before" ? entry.media.name : (entry.result?.name ?? entry.media.name);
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
