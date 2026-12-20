import { DomainError } from "@/modules/shared/domain/valueobject/domain-error";
import {
  CUSTOM_WATERMARK_SCRIPTS,
  findCustomWatermarkScript,
  watermarkScriptVersions,
  type CustomWatermarkScript,
} from "./custom-scripts";
import type {
  AntigravityAccountStatus,
  AntigravityAuthMode,
  WatermarkItemView,
  WatermarkMediaKind,
  WatermarkMediaSlice,
  WatermarkMode,
  WatermarkRunner,
  WatermarkScriptDecision,
  WatermarkStatusView,
} from "./types";
import type { StartWatermarkOptions } from "./valueobject/start-watermark-options";

export type { StartWatermarkOptions };

export const VIDEO_EXTENSIONS: Set<string> = new Set([".mp4", ".mov", ".mkv", ".avi", ".m4v", ".webm"]);
export const IMAGE_EXTENSIONS: Set<string> = new Set([".jpg", ".jpeg", ".png", ".webp"]);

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

const MAX_UPLOAD_BYTES: number = 500 * 1024 * 1024; // 500 MB

function extensionOf(filename: string): string {
  const clean: string = filename.replace(/\\/g, "/").split("/").pop() ?? "";
  const dot: number = clean.lastIndexOf(".");
  return dot > 0 ? clean.slice(dot).toLowerCase() : "";
}

export function classifyWatermarkMedia(
  filename: string,
): { kind: WatermarkMediaKind; ext: string; mime: string } | null {
  const ext: string = extensionOf(filename);
  if (VIDEO_EXTENSIONS.has(ext)) return { kind: "video", ext, mime: WATERMARK_MIME[ext] ?? "video/mp4" };
  if (IMAGE_EXTENSIONS.has(ext)) return { kind: "image", ext, mime: WATERMARK_MIME[ext] ?? "image/jpeg" };
  return null;
}

export function cleanUploadFilename(raw: string): string {
  const name: string = raw.replace(/\\/g, "/").split("/").pop()?.trim() ?? "";
  if (!name || /[<>:"|?*\x00-\x1f]/.test(name)) {
    throw new DomainError("The filename contains unsupported characters.", "invalid");
  }
  if (!classifyWatermarkMedia(name)) {
    throw new DomainError("Choose a video (MP4, MOV, MKV, AVI, M4V, WEBM) or image (JPG, PNG, WEBP).", "invalid");
  }
  return name;
}

function isBlockedHost(hostname: string): boolean {
  const normalizedHost: string = hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (
    !normalizedHost ||
    normalizedHost === "localhost" ||
    normalizedHost.endsWith(".localhost") ||
    normalizedHost.endsWith(".local")
  )
    return true;
  if (
    normalizedHost === "::1" ||
    normalizedHost === "0:0:0:0:0:0:0:1" ||
    normalizedHost.startsWith("fe80:") ||
    normalizedHost.startsWith("fc") ||
    normalizedHost.startsWith("fd")
  )
    return true;
  const ipv4: RegExpExecArray | null = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(normalizedHost);
  if (ipv4) {
    const [firstOctet, secondOctet]: [number, number] = [Number(ipv4[1]), Number(ipv4[2])];
    if (firstOctet === 0 || firstOctet === 10 || firstOctet === 127) return true;
    if (firstOctet === 169 && secondOctet === 254) return true;
    if (firstOctet === 172 && secondOctet >= 16 && secondOctet <= 31) return true;
    if (firstOctet === 192 && secondOctet === 168) return true;
  }
  return false;
}

export function validateMediaUrl(raw: string): string {
  const trimmed: string = raw.trim();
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

/** Coordinates watermark removal requests and validates inputs before invoking the runtime runner. */
export class WatermarkService {
  constructor(
    private runner: WatermarkRunner,
    private mode: WatermarkMode = "general",
  ) {}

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
      const trimmed: string = typeof code === "string" ? code.trim() : "";
      if (!trimmed) throw new DomainError("Paste the authorization code or full callback URL from Google.", "invalid");
      return this.runner.changeAuth("submit-code", trimmed);
    }
    return this.runner.changeAuth(action);
  }

  status(itemId?: string, logOffset = 0): Promise<WatermarkStatusView> {
    const offset: number = Number.isInteger(logOffset) && logOffset >= 0 ? logOffset : 0;
    return this.runner.status(itemId, offset);
  }

  async uploadFile(filename: string, bytes: Uint8Array): Promise<WatermarkItemView> {
    const safeName: string = cleanUploadFilename(filename);
    if (!bytes.byteLength) throw new DomainError("Choose a non-empty video or image file.", "invalid");
    if (bytes.byteLength > MAX_UPLOAD_BYTES) throw new DomainError("File exceeds the 500 MB upload limit.", "invalid");
    return this.runner.uploadFile(safeName, bytes);
  }

  async fetchFromUrl(url: string): Promise<WatermarkItemView> {
    const clean: string = validateMediaUrl(url);
    return this.runner.fetchFromUrl(clean);
  }

  async removeItem(itemId: string): Promise<void> {
    const id: string = itemId.trim();
    if (!id) throw new DomainError("Item id is required.", "invalid");
    await this.runner.removeItem(id);
  }

  async reorderItems(ids: string[]): Promise<WatermarkItemView[]> {
    if (!Array.isArray(ids) || !ids.length || ids.some((id) => typeof id !== "string" || !id.trim())) {
      throw new DomainError("Provide an ordered list of item ids.", "invalid");
    }
    return this.runner.reorderItems(ids);
  }

  async listScripts(): Promise<CustomWatermarkScript[]> {
    if (this.runner.listScripts) return this.runner.listScripts();
    return [...CUSTOM_WATERMARK_SCRIPTS];
  }

  async renameScript(scriptId: string, name: string): Promise<CustomWatermarkScript> {
    const id: string = scriptId.trim();
    if (!id) throw new DomainError("Script id is required.", "invalid");
    const clean: string = name.replace(/[\x00-\x1f\x7f]+/g, " ").trim();
    if (!clean) throw new DomainError("Enter a watermark type name.", "invalid");
    if (clean.length > 60) throw new DomainError("Watermark type name must be 60 characters or fewer.", "invalid");
    if (!this.runner.renameScript) {
      throw new DomainError("Renaming watermark scripts is not supported on this runtime.", "unavailable");
    }
    return this.runner.renameScript(id, clean);
  }

  async resolveScriptDecision(itemId: string, decision: string): Promise<WatermarkItemView> {
    const id: string = itemId.trim();
    if (!id) throw new DomainError("Item id is required.", "invalid");
    if (decision !== "use-script" && decision !== "continue-ai") {
      throw new DomainError("Decision must be use-script or continue-ai.", "invalid");
    }
    if (!this.runner.resolveScriptDecision) {
      throw new DomainError("Script decision is not supported on this runtime.", "unavailable");
    }
    return this.runner.resolveScriptDecision(id, decision as WatermarkScriptDecision);
  }

  async updateWatermarkScriptVersion(itemId: string): Promise<WatermarkItemView> {
    const id: string = itemId.trim();
    if (!id) throw new DomainError("Item id is required.", "invalid");
    if (!this.runner.updateWatermarkScriptVersion) {
      throw new DomainError("Saving static script versions is not supported on this runtime.", "unavailable");
    }
    return this.runner.updateWatermarkScriptVersion(id);
  }

  async start(options: StartWatermarkOptions, itemId?: string): Promise<{ started: true; count: number }> {
    if (this.mode === "custom") {
      const scripts: CustomWatermarkScript[] = await this.listScripts();
      const script: false | CustomWatermarkScript | undefined =
        typeof options.scriptId === "string" && findCustomWatermarkScript(options.scriptId, scripts);
      if (!script) throw new DomainError("Select a supported watermark type before starting.", "invalid");
      const version: number | undefined = options.scriptVersion;
      if (version !== undefined && !watermarkScriptVersions(script).some((entry) => entry.version === version)) {
        throw new DomainError("Select a supported version for this watermark type.", "invalid");
      }
      return this.runner.start(
        { scriptId: script.id, ...(version !== undefined ? { scriptVersion: version } : {}) },
        itemId,
      );
    }
    const model: string = typeof options.model === "string" ? options.model.trim() : "";
    if (!model) throw new DomainError("Select an Antigravity model before starting.", "invalid");
    const effort: string | null =
      typeof options.effort === "string" && options.effort.trim() ? options.effort.trim() : null;

    const account: AntigravityAccountStatus = await this.runner.accountStatus(false);
    if (!account.supported) {
      throw new DomainError(
        account.blocked || account.error || "Watermark removal is unavailable on this runtime.",
        "unavailable",
      );
    }
    if (!account.available) {
      throw new DomainError(account.blocked || account.error || "Antigravity is not ready.", "invalid");
    }
    const chosen: import("./types").AntigravityModel | undefined = account.models.find(
      (candidateModel) => candidateModel.id === model,
    );
    if (!chosen) {
      throw new DomainError("The selected Antigravity model is not available on this account.", "invalid");
    }
    if (effort && chosen.efforts.length && !chosen.efforts.includes(effort)) {
      throw new DomainError("The selected effort level is not available for this model.", "invalid");
    }
    return this.runner.start({ model, effort }, itemId);
  }

  stop(itemId?: string): Promise<{ stopping: boolean }> {
    return this.runner.stop(itemId);
  }

  readThumb(itemId: string): Promise<{ bytes: Uint8Array; mime: string } | null> {
    return this.runner.readThumb(itemId);
  }

  readMedia(
    itemId: string,
    which: "before" | "after",
    rangeHeader?: string | null,
  ): Promise<WatermarkMediaSlice | null> {
    return this.runner.readMedia(itemId, which, rangeHeader);
  }
}
