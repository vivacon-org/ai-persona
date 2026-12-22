import type { SocialProvider } from "@/modules/settings";

/** The tenant's accounts linked through OAuth (the OAuth engine), as a plugin sees them. */
export interface LinkedAccounts {
  /** Whether an account is linked with the server's current app (no network call). */
  linked(provider: SocialProvider): Promise<boolean>;
  /** A valid access token, renewed when near expiry or when `rejected` was turned down; null when none is linked. */
  token(provider: SocialProvider, rejected?: string): Promise<{ token: string; expiresAt: number | null } | null>;
  /** TikTok: whether the linked grant includes video.list. */
  canReadVideos(): Promise<boolean>;
  /** TikTok: the linked access token; throws when the grant lacks video.list. */
  videoAccess(): Promise<string | null>;
}
