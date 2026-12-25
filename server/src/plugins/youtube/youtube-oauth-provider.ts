import type { OAuthProvider } from "@/modules/shared/domain/port/oauth-provider";
import { HOUR } from "@/modules/shared/domain/port/clock";
import { asJsonObject } from "@/modules/shared/domain/util/json-object";
import type { JsonObject, JsonValue } from "@/modules/shared/domain/valueobject/json-value";
import type { OAuthAccount } from "@/modules/shared/domain/valueobject/oauth-account";
import type { OAuthContext } from "@/modules/shared/domain/valueobject/oauth-context";
import type { OAuthGrant } from "@/modules/shared/domain/valueobject/oauth-grant";
import type { OAuthLink } from "@/modules/shared/domain/valueobject/oauth-link";
import { codeParams, oauthJson, requestGrant } from "@/modules/shared/infra/client/oauth-code-flow";
import { GOOGLE_AUTHORIZE_URL, YOUTUBE_CHANNEL_URL, YOUTUBE_TOKEN_URL } from "./youtube-urls";

const ENDPOINT: { url: string; clientParam: string } = { url: YOUTUBE_TOKEN_URL, clientParam: "client_id" };
/** Lets the app add videos to the channel, and nothing else: it cannot change or delete any. */
export const YOUTUBE_UPLOAD_SCOPE: string = "https://www.googleapis.com/auth/youtube.upload";
// The rest is read-only: the channel's videos, comments and analytics.
const SCOPE: string = [
  "https://www.googleapis.com/auth/youtube.readonly",
  "https://www.googleapis.com/auth/yt-analytics.readonly",
  YOUTUBE_UPLOAD_SCOPE,
].join(" ");

/** Sign in with Google and share one YouTube channel: read it, and upload videos to it. */
export class YoutubeOAuthProvider implements OAuthProvider {
  readonly id: string = "youtube";
  readonly name: string = "YouTube";
  readonly renewal: NonNullable<OAuthProvider["renewal"]> = {
    // Access tokens last an hour and are renewed on use. Once a day keeps an unused grant from lapsing (6 months).
    due: (grant: OAuthGrant, now: number): boolean => !grant.expiresAt || now - grant.expiresAt > 23 * HOUR,
    renew: (context: OAuthContext, grant: OAuthGrant): Promise<OAuthGrant> =>
      requestGrant(
        context,
        ENDPOINT,
        { grant_type: "refresh_token", refresh_token: grant.refreshToken },
        grant.refreshToken,
      ),
  };

  usesPkce(): boolean {
    return false;
  }

  async authorizeUrl({ app }: OAuthContext, state: string): Promise<string> {
    const url: URL = new URL(GOOGLE_AUTHORIZE_URL);
    url.search = new URLSearchParams({
      client_id: app.clientId,
      redirect_uri: app.redirectUri,
      response_type: "code",
      scope: SCOPE,
      state,
      // offline + consent: Google returns a refresh token on every link, not only the first.
      access_type: "offline",
      prompt: "consent",
      include_granted_scopes: "true",
    }).toString();
    return url.href;
  }

  async connect(context: OAuthContext, code: string, verifier: string | null): Promise<OAuthLink> {
    const grant: OAuthGrant = await requestGrant(context, ENDPOINT, codeParams(context, code, verifier));
    const headers: Record<string, string> = { Authorization: `Bearer ${grant.accessToken}` };
    const items: JsonValue | undefined = (await oauthJson(context.fetcher, YOUTUBE_CHANNEL_URL, { headers })).items;
    const channel: JsonObject = asJsonObject(Array.isArray(items) ? items[0] : undefined);
    const title: JsonValue | undefined = asJsonObject(channel.snippet).title;
    if (typeof channel.id !== "string" || !channel.id) throw new Error("This Google account has no YouTube channel.");
    const account: OAuthAccount = { id: channel.id, name: typeof title === "string" && title ? title : "YouTube" };
    return { grant, account, accounts: [account] };
  }
}
