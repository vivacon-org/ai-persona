import { DomainError } from "../domain/model";
import { CUSTOM_WATERMARK_SCRIPTS, findCustomWatermarkScript, type CustomWatermarkScript } from "./custom-scripts";
import type {
  AntigravityAccountStatus, AntigravityAuthMode, WatermarkItemView, WatermarkMediaKind, WatermarkMediaSlice,
  WatermarkMode, WatermarkRunner, WatermarkScriptDecision, WatermarkStatusView,
} from "./types";

export const VIDEO_EXTENSIONS = new Set([".mp4", ".mov", ".mkv", ".avi", ".m4v", ".webm"]);
export const IMAGE_EXTENSIONS = new Set([".jpg", ".jpeg", ".png", ".webp"]);

export const WATERMARK_MIME: Record<string, string> = {
  ".mp4": "video/mp4",
  ".mov": "video/quicktime",
  ".mkv": "video/x-matroska",
  ".avi": "video/x-msvideo",
  ".m4v": "video/x-m4v",
  ".webm": "video/webm",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".webp": "image/webp",
};

const MAX_UPLOAD_BYTES = 500 * 1024 * 1024; // 500 MB

export function extensionOf(filename: string): string {
  const clean = filename.replace(/\\/g, "/").split("/").pop() ?? "";
  const dot = clean.lastIndexOf(".");
  return dot > 0 ? clean.slice(dot).toLowerCase() : "";
}

export function classifyWatermarkMedia(filename: string): { kind: WatermarkMediaKind; ext: string; mime: string } | null {
  const ext = extensionOf(filename);
  if (VIDEO_EXTENSIONS.has(ext)) return { kind: "video", ext, mime: WATERMARK_MIME[ext] ?? "video/mp4" };
  if (IMAGE_EXTENSIONS.has(ext)) return { kind: "image", ext, mime: WATERMARK_MIME[ext] ?? "image/jpeg" };
  return null;
}

export function cleanUploadFilename(raw: string): string {
  const name = raw.replace(/\\/g, "/").split("/").pop()?.trim() ?? "";
  if (!name || /[<>:"|?*\x00-\x1f]/.test(name)) {
    throw new DomainError("The filename contains unsupported characters.", "invalid");
  }
  if (!classifyWatermarkMedia(name)) {
    throw new DomainError("Choose a video (MP4, MOV, MKV, AVI, M4V, WEBM) or image (JPG, PNG, WEBP).", "invalid");
  }
  return name;
}

function isBlockedHost(hostname: string): boolean {
  const h = hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (!h || h === "localhost" || h.endsWith(".localhost") || h.endsWith(".local")) return true;
  if (h === "::1" || h === "0:0:0:0:0:0:0:1" || h.startsWith("fe80:") || h.startsWith("fc") || h.startsWith("fd")) return true;
  const ipv4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(h);
  if (ipv4) {
    const [a, b] = [Number(ipv4[1]), Number(ipv4[2])];
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
  }
  return false;
}

export function validateMediaUrl(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) throw new DomainError("Enter a video or image URL.", "invalid");
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new DomainError("Enter a valid http:// or https:// URL.", "invalid");
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new DomainError("Only http:// and https:// URLs are supported.", "invalid");
  }
  if (isBlockedHost(parsed.hostname)) {
    throw new DomainError("Local and private network URLs are not allowed.", "invalid");
  }
  return parsed.toString();
}

export interface StartWatermarkOptions {
  model?: string;
  scriptId?: string;
  effort?: string | null;
  minutes?: number | null;
}

/** Coordinates watermark removal requests and validates inputs before invoking the runtime runner. */
export class WatermarkService {
  constructor(private runner: WatermarkRunner, private mode: WatermarkMode = "general") {}

  accountStatus(forceRefresh = false): Promise<AntigravityAccountStatus> {
    return this.runner.accountStatus(forceRefresh);
  }

  async setAuthMode(mode: string): Promise<AntigravityAccountStatus> {
    if (mode !== "oauth" && mode !== "api-key") {
      throw new DomainError("Auth mode must be oauth or api-key.", "invalid");
    }
    return this.runner.setAuthMode(mode as AntigravityAuthMode);
  }

  async changeAuth(action: string, code?: string): Promise<AntigravityAccountStatus> {
    if (action !== "authenticate" && action !== "sign-out" && action !== "cancel" && action !== "submit-code") {
      throw new DomainError("Action must be authenticate, submit-code, cancel, or sign-out.", "invalid");
    }
    if (action === "submit-code") {
      const trimmed = typeof code === "string" ? code.trim() : "";
      if (!trimmed) throw new DomainError("Paste the authorization code or full callback URL from Google.", "invalid");
      return this.runner.changeAuth("submit-code", trimmed);
    }
    return this.runner.changeAuth(action);
  }

  status(itemId?: string, logOffset = 0): Promise<WatermarkStatusView> {
    const offset = Number.isInteger(logOffset) && logOffset >= 0 ? logOffset : 0;
    return this.runner.status(itemId, offset);
  }

  async uploadFile(filename: string, bytes: Uint8Array): Promise<WatermarkItemView> {
    const safeName = cleanUploadFilename(filename);
    if (!bytes.byteLength) throw new DomainError("Choose a non-empty video or image file.", "invalid");
    if (bytes.byteLength > MAX_UPLOAD_BYTES) throw new DomainError("File exceeds the 500 MB upload limit.", "invalid");
    return this.runner.uploadFile(safeName, bytes);
  }

  async fetchFromUrl(url: string): Promise<WatermarkItemView> {
    const clean = validateMediaUrl(url);
    return this.runner.fetchFromUrl(clean);
  }

  async removeItem(itemId: string): Promise<void> {
    const id = itemId.trim();
    if (!id) throw new DomainError("Item id is required.", "invalid");
    await this.runner.removeItem(id);
  }

  async reorderItems(ids: string[]): Promise<WatermarkItemView[]> {
    if (!Array.isArray(ids) || !ids.length || ids.some((x) => typeof x !== "string" || !x.trim())) {
      throw new DomainError("Provide an ordered list of item ids.", "invalid");
    }
    return this.runner.reorderItems(ids);
  }

  async listScripts(): Promise<CustomWatermarkScript[]> {
    if (this.runner.listScripts) return this.runner.listScripts();
    return [...CUSTOM_WATERMARK_SCRIPTS];
  }

  async renameScript(scriptId: string, name: string): Promise<CustomWatermarkScript> {
    const id = scriptId.trim();
    if (!id) throw new DomainError("Script id is required.", "invalid");
    const clean = name.replace(/[\x00-\x1f\x7f]+/g, " ").trim();
    if (!clean) throw new DomainError("Enter a watermark type name.", "invalid");
    if (clean.length > 60) throw new DomainError("Watermark type name must be 60 characters or fewer.", "invalid");
    if (!this.runner.renameScript) {
      throw new DomainError("Renaming watermark scripts is not supported on this runtime.", "unavailable");
    }
    return this.runner.renameScript(id, clean);
  }

  async resolveScriptDecision(itemId: string, decision: string): Promise<WatermarkItemView> {
    const id = itemId.trim();
    if (!id) throw new DomainError("Item id is required.", "invalid");
    if (decision !== "use-script" && decision !== "continue-ai") {
      throw new DomainError("Decision must be use-script or continue-ai.", "invalid");
    }
    if (!this.runner.resolveScriptDecision) {
      throw new DomainError("Script decision is not supported on this runtime.", "unavailable");
    }
    return this.runner.resolveScriptDecision(id, decision as WatermarkScriptDecision);
  }

  async overrideWatermarkScript(itemId: string): Promise<WatermarkItemView> {
    const id = itemId.trim();
    if (!id) throw new DomainError("Item id is required.", "invalid");
    if (!this.runner.overrideWatermarkScript) {
      throw new DomainError("Overriding static scripts is not supported on this runtime.", "unavailable");
    }
    return this.runner.overrideWatermarkScript(id);
  }

  async start(opts: StartWatermarkOptions, itemId?: string): Promise<{ started: true; count: number }> {
    const minutes = opts.minutes === undefined ? 15 : opts.minutes;
    if (minutes !== null && (!Number.isInteger(minutes) || minutes < 1 || minutes > 60)) {
      throw new DomainError("Time limit must be 1-60 minutes or No limit.", "invalid");
    }
    if (this.mode === "custom") {
      const scripts = await this.listScripts();
      const script = typeof opts.scriptId === "string" && findCustomWatermarkScript(opts.scriptId, scripts);
      if (!script) throw new DomainError("Select a supported watermark type before starting.", "invalid");
      return this.runner.start({ scriptId: script.id, minutes }, itemId);
    }
    const model = typeof opts.model === "string" ? opts.model.trim() : "";
    if (!model) throw new DomainError("Select an Antigravity model before starting.", "invalid");
    const effort = typeof opts.effort === "string" && opts.effort.trim() ? opts.effort.trim() : null;

    const account = await this.runner.accountStatus(false);
    if (!account.supported) {
      throw new DomainError(account.blocked || account.error || "Watermark removal is unavailable on this runtime.", "unavailable");
    }
    if (!account.available) {
      throw new DomainError(account.blocked || account.error || "Antigravity is not ready.", "invalid");
    }
    const chosen = account.models.find((m) => m.id === model);
    if (!chosen) {
      throw new DomainError("The selected Antigravity model is not available on this account.", "invalid");
    }
    if (effort && chosen.efforts.length && !chosen.efforts.includes(effort)) {
      throw new DomainError("The selected effort level is not available for this model.", "invalid");
    }
    return this.runner.start({ model, effort, minutes }, itemId);
  }

  stop(itemId?: string): Promise<{ stopping: boolean }> {
    return this.runner.stop(itemId);
  }

  readThumb(itemId: string): Promise<{ bytes: Uint8Array; mime: string } | null> {
    return this.runner.readThumb(itemId);
  }

  readMedia(itemId: string, which: "before" | "after", rangeHeader?: string | null): Promise<WatermarkMediaSlice | null> {
    return this.runner.readMedia(itemId, which, rangeHeader);
  }
}
