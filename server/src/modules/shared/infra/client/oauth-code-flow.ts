import { asJsonObject } from "@/modules/shared/domain/util/json-object";
import type { JsonObject, JsonValue } from "@/modules/shared/domain/valueobject/json-value";
import type { OAuthContext } from "@/modules/shared/domain/valueobject/oauth-context";
import type { OAuthGrant } from "@/modules/shared/domain/valueobject/oauth-grant";
import { ProviderRejectedError } from "@/modules/shared/domain/valueobject/provider-rejected-error";
import { isGrantRejection } from "./grant-rejection";

// The parts of the OAuth 2.0 code flow that providers share. A provider's plugin adds its URLs and parameters.

export async function oauthJson(fetcher: typeof fetch, url: string, init: RequestInit): Promise<JsonObject> {
  const response: Response = await fetcher(url, {
    ...init,
    redirect: "manual",
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) {
    const body: JsonObject = asJsonObject(await response.json().catch(() => null));
    if (isGrantRejection(response.status, body)) throw new ProviderRejectedError(response.status);
    throw new Error(`Provider request failed (HTTP ${response.status}).`);
  }
  return asJsonObject(await response.json());
}

/** Trades a code or a refresh token for a grant. `previousRefresh` is kept when the provider sends no new one. */
export async function requestGrant(
  { app, fetcher }: OAuthContext,
  endpoint: { url: string; clientParam: string },
  params: Record<string, string>,
  previousRefresh?: string,
): Promise<OAuthGrant> {
  const response: JsonObject = await oauthJson(fetcher, endpoint.url, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ [endpoint.clientParam]: app.clientId, client_secret: app.clientSecret, ...params }),
  });
  const accessToken: JsonValue | undefined = response.access_token;
  const refreshToken: JsonValue | undefined = response.refresh_token ?? previousRefresh;
  if (typeof accessToken !== "string" || !accessToken || typeof refreshToken !== "string" || !refreshToken)
    throw new Error("Provider omitted OAuth credentials.");
  const now: number = Date.now();
  return {
    accessToken,
    refreshToken,
    scope: typeof response.scope === "string" ? response.scope : null,
    expiresAt: typeof response.expires_in === "number" ? now + response.expires_in * 1000 : null,
    refreshExpiresAt: typeof response.refresh_expires_in === "number" ? now + response.refresh_expires_in * 1000 : null,
  };
}

export function codeParams({ app }: OAuthContext, code: string, verifier: string | null): Record<string, string> {
  return {
    redirect_uri: app.redirectUri,
    grant_type: "authorization_code",
    code,
    ...(verifier ? { code_verifier: verifier } : {}),
  };
}

export function isLoopback(url: URL): boolean {
  return url.hostname === "localhost" || url.hostname === "127.0.0.1";
}
