/** A YouTube channel the tenant linked through OAuth (Settings → Connections → Connect YouTube). */
export interface YoutubeLinkedAccess {
  /** Whether a channel is linked (no network call). */
  linked(): Promise<boolean>;
  /** A valid access token, refreshed when near expiry or when `rejected` was turned down; null when none is linked. */
  token(rejected?: string): Promise<{ token: string; expiresAt: number | null } | null>;
}
