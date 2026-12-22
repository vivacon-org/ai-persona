import type { OAuthProvider } from "@/modules/shared/domain/port/oauth-provider";
import { HOUR } from "@/modules/shared/domain/port/clock";
import { asJsonObject } from "@/modules/shared/domain/util/json-object";
import type { JsonObject } from "@/modules/shared/domain/valueobject/json-value";
import type { OAuthAccount } from "@/modules/shared/domain/valueobject/oauth-account";
import type { OAuthContext } from "@/modules/shared/domain/valueobject/oauth-context";
import type { OAuthGrant } from "@/modules/shared/domain/valueobject/oauth-grant";
import type { OAuthLink } from "@/modules/shared/domain/valueobject/oauth-link";
import { codeParams, isLoopback, oauthJson, requestGrant } from "@/modules/shared/infra/client/oauth-code-flow";
import { TIKTOK_AUTHORIZE_URL, TIKTOK_PROFILE_URL, TIKTOK_TOKEN_URL } from "./tiktok-urls";

const ENDPOINT: { url: string; clientParam: string } = { url: TIKTOK_TOKEN_URL, clientParam: "client_key" };

/** TikTok Login Kit: the profile name and the user's own videos. */
export class TiktokOAuthProvider implements OAuthProvider {
  readonly id: string = "tiktok";
  readonly name: string = "TikTok";
  readonly renewal: NonNullable<OAuthProvider["renewal"]> = {
    // Access tokens last a day: renewed with under 2 hours left.
    due: (grant: OAuthGrant, now: number): boolean => !grant.expiresAt || grant.expiresAt - now < 2 * HOUR,
    renew: (context: OAuthContext, grant: OAuthGrant): Promise<OAuthGrant> =>
      requestGrant(
        context,
        ENDPOINT,
        { grant_type: "refresh_token", refresh_token: grant.refreshToken },
        grant.refreshToken,
      ),
  };

  /** A loopback callback makes TikTok treat the app as a Desktop app, which needs PKCE. */
  usesPkce(callback: URL): boolean {
    return isLoopback(callback);
  }

  async authorizeUrl({ app }: OAuthContext, state: string, verifier: string | null): Promise<string> {
    const url: URL = new URL(TIKTOK_AUTHORIZE_URL);
    url.search = new URLSearchParams({
      client_key: app.clientId,
      redirect_uri: app.redirectUri,
      response_type: "code",
      scope: "user.info.basic,video.list",
      state,
      disable_auto_auth: "1",
    }).toString();
    if (verifier) {
      // TikTok Desktop requires the S256 challenge in lowercase hexadecimal.
      const digest: ArrayBuffer = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier));
      const challenge: string = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join(
        "",
      );
      url.searchParams.set("code_challenge", challenge);
      url.searchParams.set("code_challenge_method", "S256");
    }
    return url.href;
  }

  async connect(context: OAuthContext, code: string, verifier: string | null): Promise<OAuthLink> {
    const grant: OAuthGrant = await requestGrant(context, ENDPOINT, codeParams(context, code, verifier));
    const headers: Record<string, string> = { Authorization: `Bearer ${grant.accessToken}` };
    const body: JsonObject = await oauthJson(context.fetcher, TIKTOK_PROFILE_URL, { headers });
    const user: JsonObject = asJsonObject(asJsonObject(body.data).user);
    if (
      typeof user.open_id !== "string" ||
      !user.open_id ||
      typeof user.display_name !== "string" ||
      !user.display_name
    )
      throw new Error("TikTok omitted the account profile.");
    const account: OAuthAccount = { id: user.open_id, name: user.display_name };
    return { grant, account, accounts: [account] };
  }
}
