import type { OAuthApp } from "@/modules/shared/domain/valueobject/oauth-app";
import { socialCallbackPath } from "@/modules/shared/infra/client/social-urls";

type ReadValue = (name: string) => string;
type AppNames = { clientId: string; clientSecret: string; redirectUri: string; loginConfigId?: string };

// Any provider: OAUTH_<ID>_CLIENT_ID, OAUTH_<ID>_CLIENT_SECRET, optional OAUTH_<ID>_REDIRECT_URI and
// OAUTH_<ID>_LOGIN_CONFIG_ID, WEBHOOK_<ID>_VERIFY_TOKEN. <ID> is the plugin id in upper case, with _ for -.
const OAUTH_ID: RegExp = /^OAUTH_([A-Z0-9_]+)_CLIENT_ID$/;
const WEBHOOK_ID: RegExp = /^WEBHOOK_([A-Z0-9_]+)_VERIFY_TOKEN$/;
const PROVIDER_ENV: RegExp =
  /^(OAUTH_[A-Z0-9_]+_(CLIENT_ID|CLIENT_SECRET|REDIRECT_URI|LOGIN_CONFIG_ID)|WEBHOOK_[A-Z0-9_]+_VERIFY_TOKEN)$/;

/** The names used before the convention; deployed servers still have them. */
const EARLIER_NAMES: Record<string, AppNames> = {
  tiktok: {
    clientId: "TIKTOK_CLIENT_KEY",
    clientSecret: "TIKTOK_CLIENT_SECRET",
    redirectUri: "TIKTOK_REDIRECT_URI",
  },
  youtube: {
    clientId: "YOUTUBE_OAUTH_CLIENT_ID",
    clientSecret: "YOUTUBE_OAUTH_CLIENT_SECRET",
    redirectUri: "YOUTUBE_REDIRECT_URI",
  },
  meta: {
    clientId: "META_APP_ID",
    clientSecret: "META_APP_SECRET",
    redirectUri: "META_REDIRECT_URI",
    loginConfigId: "META_LOGIN_CONFIG_ID",
  },
};
const EARLIER_WEBHOOKS: Record<string, string> = { meta: "META_WEBHOOK_VERIFY_TOKEN" };

export function isProviderEnv(name: string): boolean {
  return PROVIDER_ENV.test(name);
}

function idsIn(names: readonly string[], pattern: RegExp): string[] {
  return names.flatMap((name) => {
    const id: string | undefined = pattern.exec(name)?.[1];
    return id ? [id.toLowerCase().replaceAll("_", "-")] : [];
  });
}

/** The operator's OAuth apps by plugin id. A callback defaults to APP_URL + /api/connections/<id>/callback. */
export function oauthApps(names: readonly string[], read: ReadValue, appUrl: string): Record<string, OAuthApp> {
  const ids: Set<string> = new Set([...Object.keys(EARLIER_NAMES), ...idsIn(names, OAUTH_ID)]);
  return Object.fromEntries(
    [...ids].map((id) => {
      const prefix: string = `OAUTH_${id.toUpperCase().replaceAll("-", "_")}`;
      const earlier: AppNames | undefined = EARLIER_NAMES[id];
      const value = (suffix: string, field: keyof AppNames): string =>
        read(`${prefix}_${suffix}`) || read(earlier?.[field] ?? "");
      const loginConfigId: string = value("LOGIN_CONFIG_ID", "loginConfigId");
      const app: OAuthApp = {
        clientId: value("CLIENT_ID", "clientId"),
        clientSecret: value("CLIENT_SECRET", "clientSecret"),
        redirectUri: value("REDIRECT_URI", "redirectUri") || (appUrl ? appUrl + socialCallbackPath(id) : ""),
        ...(loginConfigId ? { loginConfigId } : {}),
      };
      return [id, app];
    }),
  );
}

export function webhookTokens(names: readonly string[], read: ReadValue): Record<string, { verifyToken: string }> {
  const ids: Set<string> = new Set([...Object.keys(EARLIER_WEBHOOKS), ...idsIn(names, WEBHOOK_ID)]);
  return Object.fromEntries(
    [...ids].map((id) => {
      const name: string = `WEBHOOK_${id.toUpperCase().replaceAll("-", "_")}_VERIFY_TOKEN`;
      return [id, { verifyToken: read(name) || read(EARLIER_WEBHOOKS[id] ?? "") }];
    }),
  );
}
