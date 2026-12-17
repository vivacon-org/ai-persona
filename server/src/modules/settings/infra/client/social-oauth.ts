import type { Config } from "../../../shared/domain/valueobject/config";
import { DomainError } from "../../../shared/domain/valueobject/domain-error";
import type { JsonObject, JsonValue } from "../../../shared/domain/valueobject/json-value";
import { b64u, randomBytes, Signer, unb64u } from "../../../shared/infra/config/secrets";
import type { SettingsRepoImpl } from "../persistence/settings-repo-impl";

export type SocialProvider = keyof Config["socialOAuth"];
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
  youtube: {
    authorize: "https://accounts.google.com/o/oauth2/v2/auth",
    token: "https://oauth2.googleapis.com/token",
    scope: "https://www.googleapis.com/auth/youtube",
    clientParam: "client_id",
  },
  tiktok: {
    authorize: "https://www.tiktok.com/v2/auth/authorize/",
    token: "https://open.tiktokapis.com/v2/oauth/token/",
    scope: "user.info.basic",
    clientParam: "client_key",
  },
};

export function socialCallbackPath(provider: SocialProvider): string {
  return `/api/connections/${provider}/callback`;
}

export class SocialOAuth {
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
    const loopback: boolean = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
    return url.protocol === "https:" || (provider === "youtube" && loopback && url.protocol === "http:") ? url : null;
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
    const names: SocialProvider[] = ["youtube", "tiktok"];
    return Promise.all(
      names.map(async (provider): Promise<SocialConnection> => {
        const record: StoredConnection | null = await this.read(provider);
        const tokenSource: string | undefined = this.tokenConfigured(provider)
          ? await this.tokenSource(provider)
          : undefined;
        const configuredCallback: URL | null = this.callback(provider);
        const callbackUrl: string = configuredCallback?.href ?? new URL(socialCallbackPath(provider), origin).href;
        return {
          provider,
          callbackUrl: provider === "tiktok" && !callbackUrl.startsWith("https:") ? null : callbackUrl,
          configured: this.configured(provider) && configuredCallback?.origin === origin,
          tokenConfigured: tokenSource !== undefined,
          canRemove: record !== null && tokenSource === undefined,
          account:
            record?.clientId === this.config.socialOAuth[provider].clientId &&
            (!tokenSource || tokenSource === record.tokenSource)
              ? record.account
              : null,
        };
      }),
    );
  }

  authorize(provider: SocialProvider, state: string, codeChallenge: string): string {
    const { authorize, scope, clientParam }: (typeof providers)[SocialProvider] = providers[provider];
    const url: URL = new URL(authorize);
    const config: Config["socialOAuth"][SocialProvider] = this.config.socialOAuth[provider];
    url.search = new URLSearchParams({
      [clientParam]: config.clientId,
      redirect_uri: config.redirectUri,
      response_type: "code",
      scope,
      state,
      ...(provider === "youtube"
        ? {
            access_type: "offline",
            prompt: "select_account consent",
            code_challenge: codeChallenge,
            code_challenge_method: "S256",
          }
        : { disable_auto_auth: "1" }),
    }).toString();
    return url.href;
  }

  async connect(provider: SocialProvider, code: string, verifier: string): Promise<boolean> {
    return this.withConnection(provider, async () => {
      const config: Config["socialOAuth"][SocialProvider] = this.config.socialOAuth[provider];
      const grant: Grant = await this.exchange(provider, {
        redirect_uri: config.redirectUri,
        grant_type: "authorization_code",
        code,
        ...(provider === "youtube" ? { code_verifier: verifier } : {}),
      });
      const account: Account | null = await this.account(provider, grant.accessToken);
      if (!account) return false;
      await this.save(provider, { account, clientId: config.clientId, grant: await this.encrypt(provider, grant) });
      return true;
    });
  }

  async verifyToken(provider: SocialProvider): Promise<void> {
    if (!this.tokenConfigured(provider))
      throw new DomainError("Configure the refresh token on the server first.", "unavailable");
    await this.withConnection(provider, async () => {
      const config: Config["socialOAuth"][SocialProvider] = this.config.socialOAuth[provider];
      const tokenSource: string = await this.tokenSource(provider);
      const stored: StoredConnection | null = await this.read(provider);
      const current: StoredConnection | null = stored?.tokenSource === tokenSource ? stored : null;
      const refreshToken: string = current
        ? (await this.decryptGrant(provider, current.grant)).refreshToken
        : config.refreshToken;
      const grant: Grant = await this.exchange(provider, { grant_type: "refresh_token", refresh_token: refreshToken });
      const updated: StoredConnection = {
        account: current?.account ?? null,
        clientId: config.clientId,
        grant: await this.encrypt(provider, grant),
        tokenSource,
      };
      // TikTok can invalidate the previous refresh token before the profile request completes.
      await this.save(provider, updated);
      const account: Account | null = await this.account(provider, grant.accessToken);
      await this.save(provider, { ...updated, account });
      if (!account) throw new DomainError("The selected Google account has no YouTube channel.", "invalid");
    });
  }

  async youtubeAccess(): Promise<{ channelId: string; accessToken: string }> {
    const provider: "youtube" = "youtube";
    const source: string | undefined = this.tokenConfigured(provider) ? await this.tokenSource(provider) : undefined;
    const readConnection: () => Promise<StoredConnection & { account: Account }> = async () => {
      const record: StoredConnection | null = await this.read(provider);
      if (
        !record?.account ||
        record.clientId !== this.config.socialOAuth.youtube.clientId ||
        record.tokenSource !== source
      )
        throw new DomainError("Connect or verify YouTube in Settings to load channel uploads.", "unavailable");
      return { ...record, account: record.account };
    };
    const stored: StoredConnection & { account: Account } = await readConnection();
    const grant: Grant = await this.decryptGrant(provider, stored.grant);
    if ((grant.expiresAt ?? 0) > Date.now() + 30_000)
      return { channelId: stored.account.id, accessToken: grant.accessToken };

    return this.withConnection(provider, async () => {
      const current: StoredConnection & { account: Account } = await readConnection();
      let latest: Grant = await this.decryptGrant(provider, current.grant);
      if ((latest.expiresAt ?? 0) <= Date.now() + 30_000) {
        try {
          latest = await this.exchange(provider, { grant_type: "refresh_token", refresh_token: latest.refreshToken });
        } catch {
          throw new DomainError(
            "YouTube authorization could not be renewed. Verify or reconnect it in Settings.",
            "unavailable",
          );
        }
        await this.save(provider, { ...current, grant: await this.encrypt(provider, latest) });
      }
      return { channelId: current.account.id, accessToken: latest.accessToken };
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
    const refreshToken: JsonValue | undefined =
      response.refresh_token ?? (provider === "youtube" ? params.refresh_token : undefined);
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

  private async account(provider: SocialProvider, token: string): Promise<Account | null> {
    const headers: Record<string, string> = { Authorization: `Bearer ${token}` };
    if (provider === "youtube") {
      const body: JsonObject = await this.oauthJson(
        "https://www.googleapis.com/youtube/v3/channels?part=snippet&mine=true",
        { headers },
      );
      const channel: JsonObject = object(Array.isArray(body.items) ? body.items[0] : undefined);
      const title: JsonValue | undefined = object(channel.snippet).title;
      return typeof channel.id === "string" && channel.id && typeof title === "string" && title
        ? { id: channel.id, name: title }
        : null;
    }
    const body: JsonObject = await this.oauthJson(
      "https://open.tiktokapis.com/v2/user/info/?fields=open_id,display_name",
      { headers },
    );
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

function object<Value>(value: Value): JsonObject {
  return value !== null && typeof value === "object" && !Array.isArray(value) ? (value as JsonObject) : {};
}
