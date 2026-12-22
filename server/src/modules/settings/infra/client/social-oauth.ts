import { TIKTOK_AUTHORIZE_URL, TIKTOK_PROFILE_URL, TIKTOK_TOKEN_URL } from "@/modules/shared/infra/client/social-urls";
import type { TiktokTokenSource } from "@/modules/shared/infra/client/model/tiktok-token-source";
import type { Config } from "@/modules/shared/domain/valueobject/config";
import { DomainError } from "@/modules/shared/domain/valueobject/domain-error";
import type { JsonObject, JsonValue } from "@/modules/shared/domain/valueobject/json-value";
import { b64u, randomBytes, Signer, unb64u } from "@/modules/shared/infra/config/secrets";
import type { SettingsRepoImpl } from "@/modules/settings/infra/persistence/settings-repo-impl";

export type SocialProvider = "tiktok";
type Account = { id: string; name: string };
type StoredConnection = { account: Account | null; clientId: string; grant: string; tokenSource?: string };
type Grant = {
  accessToken: string;
  refreshToken: string;
  scope: string | null;
  expiresAt: number | null;
  refreshExpiresAt: number | null;
};
export type SocialConnection = {
  provider: SocialProvider;
  callbackUrl: string | null;
  configured: boolean;
  tokenConfigured: boolean;
  canRemove: boolean;
  account: Account | null;
};

const providers: Record<SocialProvider, { authorize: string; token: string; scope: string; clientParam: string }> = {
  tiktok: {
    authorize: TIKTOK_AUTHORIZE_URL,
    token: TIKTOK_TOKEN_URL,
    scope: "user.info.basic,video.list",
    clientParam: "client_key",
  },
};

export function socialCallbackPath(provider: SocialProvider): string {
  return `/api/connections/${provider}/callback`;
}

function isLoopback(url: URL): boolean {
  return url.hostname === "localhost" || url.hostname === "127.0.0.1";
}

export class SocialOAuth implements TiktokTokenSource {
  private signer: Signer;

  constructor(
    private settingsRepo: SettingsRepoImpl,
    private config: Config,
    private fetcher: typeof fetch = (input, init) => fetch(input, init),
  ) {
    this.signer = new Signer(config.appSecret);
  }

  callback(provider: SocialProvider): URL | null {
    const url: URL | null = URL.parse(this.config.socialOAuth[provider].redirectUri);
    if (!url || url.pathname !== socialCallbackPath(provider) || url.search || url.hash || url.username || url.password)
      return null;
    if (isLoopback(url)) return url.port && (url.protocol === "http:" || url.protocol === "https:") ? url : null;
    return url.protocol === "https:" ? url : null;
  }

  configured(provider: SocialProvider): boolean {
    const { clientId, clientSecret }: Config["socialOAuth"][SocialProvider] = this.config.socialOAuth[provider];
    return Boolean(clientId && clientSecret && !this.tokenConfigured(provider) && this.callback(provider));
  }

  tokenConfigured(provider: SocialProvider): boolean {
    const { clientId, clientSecret, refreshToken }: Config["socialOAuth"][SocialProvider] =
      this.config.socialOAuth[provider];
    return Boolean(clientId && clientSecret && refreshToken);
  }

  async status(origin: string): Promise<SocialConnection[]> {
    const provider: SocialProvider = "tiktok";
    const record: StoredConnection | null = await this.read(provider);
    const tokenSource: string | undefined = this.tokenConfigured(provider)
      ? await this.tokenSource(provider)
      : undefined;
    const configuredCallback: URL | null = this.callback(provider);
    const callbackUrl: string = configuredCallback?.href ?? new URL(socialCallbackPath(provider), origin).href;
    return [
      {
        provider,
        callbackUrl: configuredCallback || callbackUrl.startsWith("https:") ? callbackUrl : null,
        configured: this.configured(provider) && configuredCallback?.origin === origin,
        tokenConfigured: tokenSource !== undefined,
        canRemove: record !== null && tokenSource === undefined,
        account:
          record?.clientId === this.config.socialOAuth[provider].clientId &&
          (!tokenSource || tokenSource === record.tokenSource)
            ? record.account
            : null,
      },
    ];
  }

  private async desktopVerifier(provider: SocialProvider, state: string): Promise<string | null> {
    const callback: URL | null = this.callback(provider);
    if (!callback || !isLoopback(callback)) return null;
    // Derive a per-login verifier from the session-bound random state, without exposing it in the browser.
    return this.signer.sign(`desktop-pkce:${provider}:${callback.href}:${state}`);
  }

  async authorize(provider: SocialProvider, state: string): Promise<string> {
    const { authorize, scope, clientParam }: (typeof providers)[SocialProvider] = providers[provider];
    const url: URL = new URL(authorize);
    const config: Config["socialOAuth"][SocialProvider] = this.config.socialOAuth[provider];
    url.search = new URLSearchParams({
      [clientParam]: config.clientId,
      redirect_uri: config.redirectUri,
      response_type: "code",
      scope,
      state,
      disable_auto_auth: "1",
    }).toString();
    const verifier: string | null = await this.desktopVerifier(provider, state);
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

  async connect(provider: SocialProvider, code: string, state: string): Promise<void> {
    return this.withConnection(provider, async () => {
      const config: Config["socialOAuth"][SocialProvider] = this.config.socialOAuth[provider];
      const verifier: string | null = await this.desktopVerifier(provider, state);
      const grant: Grant = await this.exchange(provider, {
        redirect_uri: config.redirectUri,
        grant_type: "authorization_code",
        code,
        ...(verifier ? { code_verifier: verifier } : {}),
      });
      const account: Account = await this.account(grant.accessToken);
      await this.save(provider, { account, clientId: config.clientId, grant: await this.encrypt(provider, grant) });
    });
  }

  async verifyToken(provider: SocialProvider): Promise<void> {
    if (!this.tokenConfigured(provider))
      throw new DomainError("Configure the refresh token on the server first.", "unavailable");
    await this.access(provider, true);
  }

  async canReadVideos(): Promise<boolean> {
    const current: StoredConnection | null = await this.currentConnection("tiktok");
    if (current) {
      const grant: Grant = await this.decryptGrant("tiktok", current.grant);
      return hasVideoScope(grant);
    }
    return Boolean(this.config.socialOAuth.tiktok.accessToken);
  }

  async videoAccess(): Promise<string | null> {
    const grant: Grant | null = await this.access("tiktok", false);
    if (grant) {
      if (!hasVideoScope(grant))
        throw new DomainError("Reconnect TikTok with the video.list permission.", "unavailable");
      return grant.accessToken;
    }
    return this.config.socialOAuth.tiktok.accessToken || null;
  }

  private async currentConnection(provider: SocialProvider): Promise<StoredConnection | null> {
    const stored: StoredConnection | null = await this.read(provider);
    const source: string | undefined = this.tokenConfigured(provider) ? await this.tokenSource(provider) : undefined;
    return stored?.clientId === this.config.socialOAuth[provider].clientId && stored?.tokenSource === source
      ? stored
      : null;
  }

  private async access(provider: SocialProvider, verify: boolean): Promise<Grant | null> {
    return this.withConnection(provider, async () => {
      const config: Config["socialOAuth"][SocialProvider] = this.config.socialOAuth[provider];
      const current: StoredConnection | null = await this.currentConnection(provider);
      const saved: Grant | null = current ? await this.decryptGrant(provider, current.grant) : null;
      if (!verify && saved?.expiresAt && saved.expiresAt > Date.now() + 60000) return saved;
      if (!saved && !this.tokenConfigured(provider)) return null;
      const grant: Grant = await this.exchange(provider, {
        grant_type: "refresh_token",
        refresh_token: saved?.refreshToken ?? config.refreshToken,
      });
      grant.scope ??= saved?.scope ?? null;
      const updated: StoredConnection = {
        account: current?.account ?? null,
        clientId: config.clientId,
        grant: await this.encrypt(provider, grant),
        ...(this.tokenConfigured(provider) ? { tokenSource: await this.tokenSource(provider) } : {}),
      };
      // Persist rotated credentials before making any further requests.
      await this.save(provider, updated);
      if (verify || !updated.account) {
        const account: Account = await this.account(grant.accessToken);
        await this.save(provider, { ...updated, account });
      }
      return grant;
    });
  }

  async disconnect(provider: SocialProvider): Promise<void> {
    if (this.tokenConfigured(provider))
      throw new DomainError("Remove the configured refresh token from the server first.", "conflict");
    await this.withConnection(provider, () => this.settingsRepo.delete(`connection.${provider}`));
  }

  private async withConnection<Result>(provider: SocialProvider, action: () => Promise<Result>): Promise<Result> {
    const lockKey: string = `lock.connection.${provider}`;
    const lock: string | null = await this.settingsRepo.claim(lockKey, 60_000);
    if (!lock) throw new DomainError("A connection update is already in progress. Try again shortly.", "conflict");
    try {
      return await action();
    } finally {
      await this.settingsRepo.release(lockKey, lock);
    }
  }

  private async tokenSource(provider: SocialProvider): Promise<string> {
    const { clientId, refreshToken }: Config["socialOAuth"][SocialProvider] = this.config.socialOAuth[provider];
    return this.signer.sign(JSON.stringify(["social-refresh-source", provider, clientId, refreshToken]));
  }

  private async read(provider: SocialProvider): Promise<StoredConnection | null> {
    const stored: string | null = await this.settingsRepo.get(`connection.${provider}`);
    return stored ? JSON.parse(stored) : null;
  }

  private async save(provider: SocialProvider, record: StoredConnection): Promise<void> {
    await this.settingsRepo.set(`connection.${provider}`, JSON.stringify(record));
  }

  private async exchange(provider: SocialProvider, params: Record<string, string>): Promise<Grant> {
    const config: Config["socialOAuth"][SocialProvider] = this.config.socialOAuth[provider];
    const { clientParam, token }: (typeof providers)[SocialProvider] = providers[provider];
    const response: JsonObject = await this.oauthJson(token, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ [clientParam]: config.clientId, client_secret: config.clientSecret, ...params }),
    });
    const accessToken: JsonValue | undefined = response.access_token;
    const refreshToken: JsonValue | undefined = response.refresh_token;
    if (typeof accessToken !== "string" || !accessToken || typeof refreshToken !== "string" || !refreshToken)
      throw new Error("Provider omitted OAuth credentials.");
    const now: number = Date.now();
    return {
      accessToken,
      refreshToken,
      scope: typeof response.scope === "string" ? response.scope : null,
      expiresAt: typeof response.expires_in === "number" ? now + response.expires_in * 1000 : null,
      refreshExpiresAt:
        typeof response.refresh_expires_in === "number" ? now + response.refresh_expires_in * 1000 : null,
    };
  }

  private async account(token: string): Promise<Account> {
    const headers: Record<string, string> = { Authorization: `Bearer ${token}` };
    const body: JsonObject = await this.oauthJson(TIKTOK_PROFILE_URL, { headers });
    const user: JsonObject = object(object(body.data).user);
    if (
      typeof user.open_id !== "string" ||
      !user.open_id ||
      typeof user.display_name !== "string" ||
      !user.display_name
    )
      throw new Error("TikTok omitted the account profile.");
    return { id: user.open_id, name: user.display_name };
  }

  private async oauthJson(url: string, init: RequestInit): Promise<JsonObject> {
    const response: Response = await this.fetcher(url, {
      ...init,
      redirect: "manual",
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) throw new Error("Provider rejected the request.");
    return object(await response.json());
  }

  private async encryptionKey(): Promise<CryptoKey> {
    const material: ArrayBuffer = await crypto.subtle.digest(
      "SHA-256",
      new TextEncoder().encode("social-oauth:" + this.config.appSecret),
    );
    return crypto.subtle.importKey("raw", material, "AES-GCM", false, ["encrypt", "decrypt"]);
  }

  private encryptionParams(
    provider: SocialProvider,
    iv: Uint8Array<ArrayBuffer>,
  ): { name: "AES-GCM"; iv: Uint8Array<ArrayBuffer>; additionalData: Uint8Array<ArrayBuffer> } {
    const clientId: string = this.config.socialOAuth[provider].clientId;
    return { name: "AES-GCM", iv, additionalData: new TextEncoder().encode(`${provider}:${clientId}`) };
  }

  private async encrypt(provider: SocialProvider, grant: Grant): Promise<string> {
    const iv: Uint8Array<ArrayBuffer> = randomBytes(12);
    const encrypted: ArrayBuffer = await crypto.subtle.encrypt(
      this.encryptionParams(provider, iv),
      await this.encryptionKey(),
      new TextEncoder().encode(JSON.stringify(grant)),
    );
    return `v1.${b64u(iv)}.${b64u(new Uint8Array(encrypted))}`;
  }

  private async decryptGrant(provider: SocialProvider, stored: string): Promise<Grant> {
    const [version, iv, encrypted]: string[] = stored.split(".");
    if (version !== "v1" || !iv || !encrypted) throw new Error("Invalid stored OAuth grant.");
    const bytes: ArrayBuffer = await crypto.subtle.decrypt(
      this.encryptionParams(provider, unb64u(iv)),
      await this.encryptionKey(),
      unb64u(encrypted),
    );
    const grant: JsonObject = object(JSON.parse(new TextDecoder().decode(bytes)));
    if (
      typeof grant.refreshToken !== "string" ||
      !grant.refreshToken ||
      typeof grant.accessToken !== "string" ||
      !grant.accessToken
    )
      throw new Error("Stored grant has no OAuth credentials.");
    return {
      accessToken: grant.accessToken,
      refreshToken: grant.refreshToken,
      scope: typeof grant.scope === "string" ? grant.scope : null,
      expiresAt: typeof grant.expiresAt === "number" ? grant.expiresAt : null,
      refreshExpiresAt: typeof grant.refreshExpiresAt === "number" ? grant.refreshExpiresAt : null,
    };
  }
}

function hasVideoScope(grant: Grant): boolean {
  return grant.scope?.split(/[, ]+/).includes("video.list") ?? false;
}

function object<Value>(value: Value): JsonObject {
  return value !== null && typeof value === "object" && !Array.isArray(value) ? (value as JsonObject) : {};
}
