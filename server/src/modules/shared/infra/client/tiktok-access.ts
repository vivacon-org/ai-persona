import type { TiktokTokenSource } from "./model/tiktok-token-source";
import { TiktokError } from "./tiktok-error";

/** Resolves TikTok API credentials from either a direct access token or an OAuth token source. */
export class TiktokAccess {
  constructor(private credentials: string | TiktokTokenSource) {}

  async configured(): Promise<boolean> {
    if (typeof this.credentials === "string") return Boolean(this.credentials);
    return this.credentials.canReadVideos();
  }

  async get(): Promise<string> {
    const token: string | null =
      typeof this.credentials === "string" ? this.credentials || null : await this.credentials.videoAccess();
    if (!token)
      throw new TiktokError(
        "TikTok is not linked: connect it, or add a TikTok access token, in Settings → Connections.",
      );
    return token;
  }
}
