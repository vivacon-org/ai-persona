import { DomainError } from "../domain/model";
import type { AntigravityAccountStatus, WatermarkItemView, WatermarkRunner, WatermarkStatusView } from "../domain/ports";

const MSG = "Watermark removal requires the local Node server (Antigravity CLI + FFmpeg).";

/** Used on Cloudflare Workers where local CLI tools (agy, ffmpeg, yt-dlp) cannot run. */
export class UnavailableWatermarkRunner implements WatermarkRunner {
  async accountStatus(): Promise<AntigravityAccountStatus> {
    return { supported: false, authMode: "oauth", apiKeySet: false, authenticated: false, available: false, models: [], blocked: MSG };
  }
  async setAuthMode(): Promise<AntigravityAccountStatus> {
    throw new DomainError(MSG, "unavailable");
  }
  async changeAuth(): Promise<AntigravityAccountStatus> {
    throw new DomainError(MSG, "unavailable");
  }
  async status(): Promise<WatermarkStatusView> {
    return {
      supported: false, reason: MSG, running: false, activeItemId: null,
      uploading: false, fetchingUrl: false, items: [], logsItemId: null, logs: [], logOffset: 0, logNext: 0, logMore: false,
    };
  }
  async uploadFile(): Promise<WatermarkItemView> {
    throw new DomainError(MSG, "unavailable");
  }
  async fetchFromUrl(): Promise<WatermarkItemView> {
    throw new DomainError(MSG, "unavailable");
  }
  async removeItem(): Promise<void> {
    throw new DomainError(MSG, "unavailable");
  }
  async reorderItems(): Promise<WatermarkItemView[]> {
    throw new DomainError(MSG, "unavailable");
  }
  async start(): Promise<never> {
    throw new DomainError(MSG, "unavailable");
  }
  async stop(): Promise<{ stopping: boolean }> {
    return { stopping: false };
  }
  async readThumb(): Promise<null> {
    return null;
  }
  async readMedia(): Promise<null> {
    return null;
  }
}
