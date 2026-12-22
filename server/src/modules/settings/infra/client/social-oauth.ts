import { asJsonObject } from "@/modules/shared/domain/util/json-object";
import {
  GOOGLE_AUTHORIZE_URL,
  socialCallbackPath,
  TIKTOK_AUTHORIZE_URL,
  TIKTOK_PROFILE_URL,
  TIKTOK_TOKEN_URL,
  YOUTUBE_CHANNEL_URL,
  YOUTUBE_TOKEN_URL,
} from "@/modules/shared/infra/client/social-urls";
import type { Config } from "@/modules/shared/domain/valueobject/config";
import { DomainError } from "@/modules/shared/domain/valueobject/domain-error";
import type { JsonObject, JsonValue } from "@/modules/shared/domain/valueobject/json-value";
import { b64u, randomBytes, Signer, unb64u } from "@/modules/shared/infra/config/secrets";
import type { SettingsRepoImpl } from "@/modules/settings/infra/persistence/settings-repo-impl";
import type { TenantKeyWriter } from "@/modules/settings/domain/port/tenant-key-writer";
import type { WebhookAccountWriter } from "@/modules/settings/domain/port/webhook-account-writer";
import { MetaLogin } from "./meta-login";
import type { MetaPage } from "./model/meta-page";
import { ProviderRejectedError } from "./model/provider-rejected-error";
import { isGrantRejection } from "./grant-rejection";
import type { Log } from "@/modules/shared/domain/port/logger";

export type SocialProvider = "tiktok" | "youtube" | "meta";
export const socialProviders: readonly SocialProvider[] = ["tiktok", "youtube", "meta"];
type Account = { id: string; name: string };
type PageChoice = { id: string; name: string };
/** pages: Meta only, the Pages the user granted (no tokens), to switch between them. */
/** checkedAt: last keep-alive (refresh or check); error: the provider turned the grant down, the user must reconnect. */
type StoredConnection = {
  account: Account | null;
  clientId: string;
  grant: string;
  pages?: PageChoice[];
  checkedAt?: number;
  error?: string;
};

const HOUR: number = 3_600_000;
type Grant = {
  accessToken: string;
  refreshToken: string;
  scope: string | null;
  expiresAt: number | null;
  refreshExpiresAt: number | null;
};
export type SocialConnection = {
  provider: SocialProvider;
  /** Only for the operator: the URL to register in the provider's console (null when it would not be accepted). */
  callbackUrl: string | null;
  configured: boolean;
  canRemove: boolean;
  account: Account | null;
  /** Meta: the Pages the user can switch to (account.id is the one in use). */
  pages?: PageChoice[];
  /** Set when the provider turned the saved grant down: the user must reconnect. */
  error: string | null;
};

type ProviderSpec = {
  authorize: string;
  token: string;
  scope: string;
  clientParam: string;
  /** Extra query parameters for the consent page. */
  authorizeParams: Record<string, string>;
  /** Google accepts an http://localhost callback for local use; TikTok needs HTTPS everywhere. */
  localHttp: boolean;
};

const providers: Record<SocialProvider, ProviderSpec> = {
  tiktok: {
    authorize: TIKTOK_AUTHORIZE_URL,
    token: TIKTOK_TOKEN_URL,
    scope: "user.info.basic,video.list",
    clientParam: "client_key",
    authorizeParams: { disable_auto_auth: "1" },
    // A loopback callback makes TikTok treat the app as a Desktop app, which needs PKCE (see desktopVerifier).
    localHttp: true,
  },
  // Read-only: the app reads the channel's videos and analytics, it never uploads.
  youtube: {
    authorize: GOOGLE_AUTHORIZE_URL,
    token: YOUTUBE_TOKEN_URL,
    scope: "https://www.googleapis.com/auth/youtube.readonly https://www.googleapis.com/auth/yt-analytics.readonly",
    clientParam: "client_id",
    // offline + consent: Google returns a refresh token on every link, not only the first.
    authorizeParams: { access_type: "offline", prompt: "consent", include_granted_scopes: "true" },
    localHttp: true,
  },
  // Facebook Login for Business. The dialog URL carries the Graph version (MetaLogin.dialogUrl).
  meta: {
    authorize: "",
    token: "",
    scope: [
      "pages_show_list",
      "pages_read_engagement",
      "pages_manage_posts",
      "read_insights",
      "business_management",
      "instagram_basic",
      "instagram_content_publish",
      "instagram_manage_insights",
    ].join(","),
    clientParam: "client_id",
    authorizeParams: {},
    localHttp: true,
  },
};

export { socialCallbackPath };

/** Asked for only when the operator turned webhooks on: a Meta app without them would refuse the whole login. */
const META_INBOX_SCOPES: string =
  "instagram_manage_comments,pages_manage_metadata,pages_read_user_content,pages_manage_engagement";

function isLoopback(url: URL): boolean {
  return url.hostname === "localhost" || url.hostname === "127.0.0.1";
}

export class SocialOAuth {
  private signer: Signer;

  constructor(
    private settingsRepo: SettingsRepoImpl,
    private config: Config,
    private fetcher: typeof fetch = (input, init) => fetch(input, init),
    /** Where a linked Meta Page's token and IDs are saved, as the tenant's own Meta keys. */
    private tenantKeys: TenantKeyWriter | null = null,
    /** Bound into every grant's encryption, so a grant copied to another tenant does not decrypt. */
    private tenantId: string = "owner",
    private webhookAccounts: WebhookAccountWriter | null = null,
  ) {
    this.signer = new Signer(config.appSecret);
  }

  callback(provider: SocialProvider): URL | null {
    const url: URL | null = URL.parse(this.config.socialOAuth[provider].redirectUri);
    if (!url || url.pathname !== socialCallbackPath(provider) || url.search || url.hash || url.username || url.password)
      return null;
    return isSecureCallback(provider, url) ? url : null;
  }

  configured(provider: SocialProvider): boolean {
    const { clientId, clientSecret }: Config["socialOAuth"][SocialProvider] = this.config.socialOAuth[provider];
    return Boolean(clientId && clientSecret && this.callback(provider));
  }

  /** operator: include the callback URL to register (server setup); other users never see setup details. */
  async status(origin: string, operator: boolean = false): Promise<SocialConnection[]> {
    return Promise.all(
      socialProviders.map(async (provider) => {
        const record: StoredConnection | null = await this.read(provider);
        const configuredCallback: URL | null = this.callback(provider);
        const callbackUrl: URL = configuredCallback ?? new URL(socialCallbackPath(provider), origin);
        return {
          provider,
          callbackUrl: operator && isSecureCallback(provider, callbackUrl) ? callbackUrl.href : null,
          configured: this.configured(provider) && configuredCallback?.origin === origin,
          canRemove: record !== null,
          account: record?.clientId === this.config.socialOAuth[provider].clientId ? record.account : null,
          ...(record?.pages ? { pages: record.pages } : {}),
          error: record?.error ?? null,
        };
      }),
    );
  }

  private async desktopVerifier(provider: SocialProvider, state: string): Promise<string | null> {
    const callback: URL | null = this.callback(provider);
    // TikTok's Desktop flow (a loopback callback) requires PKCE; Google and Meta web clients do not use it here.
    if (provider !== "tiktok" || !callback || !isLoopback(callback)) return null;
    // Derive a per-login verifier from the session-bound random state, without exposing it in the browser.
    return this.signer.sign(`desktop-pkce:${this.tenantId}:${provider}:${callback.href}:${state}`);
  }

  async authorize(provider: SocialProvider, state: string): Promise<string> {
    const { authorize, scope: baseScope, clientParam, authorizeParams }: ProviderSpec = providers[provider];
    const scope: string = provider === "meta" && this.webhooksOn ? `${baseScope},${META_INBOX_SCOPES}` : baseScope;
    const url: URL = new URL(provider === "meta" ? new MetaLogin(this.config, this.fetcher).dialogUrl() : authorize);
    const config: Config["socialOAuth"][SocialProvider] = this.config.socialOAuth[provider];
    // A Facebook Login for Business configuration, when set, replaces the scope list.
    const loginConfig: string = provider === "meta" ? (this.config.socialOAuth.meta.loginConfigId ?? "") : "";
    url.search = new URLSearchParams({
      [clientParam]: config.clientId,
      redirect_uri: config.redirectUri,
      response_type: "code",
      ...(loginConfig ? { config_id: loginConfig } : { scope }),
      state,
      ...authorizeParams,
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
    if (provider === "meta") return this.withConnection(provider, () => this.connectMeta(code));
    return this.withConnection(provider, async () => {
      const config: Config["socialOAuth"][SocialProvider] = this.config.socialOAuth[provider];
      const verifier: string | null = await this.desktopVerifier(provider, state);
      const grant: Grant = await this.exchange(provider, {
        redirect_uri: config.redirectUri,
        grant_type: "authorization_code",
        code,
        ...(verifier ? { code_verifier: verifier } : {}),
      });
      const account: Account = await this.account(provider, grant.accessToken);
      await this.save(provider, { account, clientId: config.clientId, grant: await this.encrypt(provider, grant) });
    });
  }

  /** Switches the linked Meta Page (and its Instagram account) to another Page the user granted. */
  async selectMetaPage(pageId: string): Promise<void> {
    await this.withConnection("meta", async () => {
      const current: StoredConnection | null = await this.currentConnection("meta");
      if (!current) throw new DomainError("Connect Meta first.", "not_found");
      const userToken: string = (await this.decryptGrant("meta", current.grant)).accessToken;
      const pages: MetaPage[] = await new MetaLogin(this.config, this.fetcher).pages(userToken).catch(() => {
        throw new DomainError("Meta login expired. Reconnect Meta to choose another Page.", "unavailable");
      });
      const page: MetaPage | undefined = pages.find((candidate) => candidate.id === pageId);
      if (!page) throw new DomainError("That Facebook Page is not shared with this app.", "not_found");
      await this.save("meta", {
        ...withoutError(current),
        account: metaAccount(page),
        clientId: current.clientId,
        grant: current.grant,
        pages: pages.map(pageChoice),
        checkedAt: Date.now(),
      });
      await this.useMetaPage(page);
    });
  }

  private get webhooksOn(): boolean {
    return this.config.webhooks.meta.verifyToken !== "";
  }

  /**
   * Sends this Page's comments to the tenant's inbox. The Page comes from Meta's own answer about the user, never from
   * an id somebody typed. Without the permission the link still works, and comments arrive by the hourly sync.
   */
  private async listen(page: MetaPage): Promise<void> {
    if (!this.webhookAccounts) return;
    const live: boolean =
      this.webhooksOn &&
      (await new MetaLogin(this.config, this.fetcher).subscribe(page).then(
        () => true,
        () => false,
      ));
    await this.webhookAccounts.replace("meta", [page.id, ...(page.instagram ? [page.instagram.id] : [])], live);
  }

  /** Daily: subscribes Pages linked before webhooks were turned on, and repairs a lost subscription. */
  private async renewListening(current: StoredConnection): Promise<void> {
    if (!this.webhooksOn || !this.webhookAccounts) return;
    const { accessToken } = await this.decryptGrant("meta", current.grant);
    const pages: MetaPage[] = await new MetaLogin(this.config, this.fetcher).pages(accessToken);
    const page: MetaPage | undefined = pages.find((candidate) => candidate.id === current.account?.id);
    if (page) await this.listen(page);
  }

  private async connectMeta(code: string): Promise<void> {
    const login: MetaLogin = new MetaLogin(this.config, this.fetcher);
    const userToken: string = await login.userToken(code);
    const pages: MetaPage[] = await login.pages(userToken);
    const page: MetaPage | undefined = pages.find((candidate) => candidate.instagram) ?? pages[0];
    if (!page) throw new Error("No Facebook Page was shared with the app.");
    // The long-lived user token is kept (encrypted) only to switch Pages later; publishing uses the Page token.
    const grant: Grant = {
      accessToken: userToken,
      refreshToken: "",
      scope: null,
      expiresAt: null,
      refreshExpiresAt: null,
    };
    await this.save("meta", {
      account: metaAccount(page),
      clientId: this.config.socialOAuth.meta.clientId,
      grant: await this.encrypt("meta", grant),
      pages: pages.map(pageChoice),
    });
    await this.useMetaPage(page);
  }

  /** The Page's token and IDs become the tenant's Meta keys, so publishing, trends and analytics use them as is. */
  private async useMetaPage(page: MetaPage): Promise<void> {
    if (!this.tenantKeys) throw new Error("Meta keys cannot be saved here.");
    // One transaction: a job never pairs the new Page token with the old Page or Instagram ID.
    await this.tenantKeys.update({
      META_ACCESS_TOKEN: page.token,
      META_PAGE_ID: page.id,
      META_IG_USER_ID: page.instagram?.id ?? null,
    });
    await this.listen(page);
  }

  /** TikTok: whether the linked account's grant includes video.list (false when none is linked). */
  async canReadVideos(): Promise<boolean> {
    const current: StoredConnection | null = await this.currentConnection("tiktok");
    if (!current) return false;
    return hasVideoScope(await this.decryptGrant("tiktok", current.grant));
  }

  /** Whether this tenant has linked an account with the server's current app (no network call). */
  async linked(provider: SocialProvider): Promise<boolean> {
    return (await this.currentConnection(provider)) !== null;
  }

  /** A valid access token for the linked account (refreshed when near expiry or when `rejected` was turned down). */
  async token(
    provider: SocialProvider,
    rejected?: string,
  ): Promise<{ token: string; expiresAt: number | null } | null> {
    const grant: Grant | null = await this.access(provider, rejected);
    return grant ? { token: grant.accessToken, expiresAt: grant.expiresAt } : null;
  }

  async videoAccess(): Promise<string | null> {
    const grant: Grant | null = await this.access("tiktok");
    if (grant && !hasVideoScope(grant))
      throw new DomainError("Reconnect TikTok with the video.list permission.", "unavailable");
    return grant?.accessToken ?? null;
  }

  private async currentConnection(provider: SocialProvider): Promise<StoredConnection | null> {
    const stored: StoredConnection | null = await this.read(provider);
    return stored?.clientId === this.config.socialOAuth[provider].clientId ? stored : null;
  }

  private async access(provider: SocialProvider, rejected?: string): Promise<Grant | null> {
    const usable: (grant: Grant) => boolean = (grant) =>
      !!grant.expiresAt && grant.expiresAt > Date.now() + 60000 && grant.accessToken !== rejected;
    // A still-valid token needs no lock: only a refresh writes.
    const first: StoredConnection | null = await this.currentConnection(provider);
    if (!first) return null;
    const unlocked: Grant = await this.decryptGrant(provider, first.grant);
    if (usable(unlocked)) return unlocked;
    return this.withConnection(provider, async () => {
      const config: Config["socialOAuth"][SocialProvider] = this.config.socialOAuth[provider];
      const current: StoredConnection | null = await this.currentConnection(provider);
      const saved: Grant | null = current ? await this.decryptGrant(provider, current.grant) : null;
      if (!saved) return null;
      // Another request may have refreshed it while this one waited for the lock.
      if (usable(saved) && saved.accessToken !== unlocked.accessToken) return saved;
      const grant: Grant = await this.exchange(
        provider,
        { grant_type: "refresh_token", refresh_token: saved.refreshToken },
        saved.refreshToken,
      );
      grant.scope ??= saved.scope;
      const updated: StoredConnection = {
        ...(current ? withoutError(current) : {}),
        account: current?.account ?? null,
        clientId: config.clientId,
        grant: await this.encrypt(provider, grant),
        checkedAt: Date.now(),
      };
      // Persist rotated credentials before making any further requests.
      await this.save(provider, updated);
      if (!updated.account) {
        const account: Account = await this.account(provider, grant.accessToken);
        await this.save(provider, { ...updated, account });
      }
      return grant;
    });
  }

  /**
   * Hourly, per tenant: renews linked tokens before they expire, so a grant never lapses for lack of use
   * (TikTok access tokens last a day; Google drops refresh tokens unused for 6 months), and checks the linked Meta
   * Page token once a day (it does not expire, but the user can revoke it). A grant the provider turns down is
   * flagged for Settings; network errors are only logged and retried next hour.
   */
  /** include: providers whose integration is on (a turned-off one is left alone). */
  async keepAlive(log: Log, include: (provider: SocialProvider) => boolean = () => true): Promise<void> {
    const now: number = Date.now();
    for (const provider of socialProviders.filter(include)) {
      const current: StoredConnection | null = await this.currentConnection(provider);
      // A flagged connection is retried once a day, in case the provider's answer was a mistake.
      if (!current || (current.error && current.checkedAt && now - current.checkedAt < 24 * HOUR)) continue;
      try {
        if (provider === "meta") {
          if (current.checkedAt && now - current.checkedAt < 24 * HOUR) continue;
          if (!this.config.meta.token) continue;
          await new MetaLogin(this.config, this.fetcher).check(this.config.meta.token);
          await this.save(provider, { ...withoutError(current), checkedAt: now });
          await this.renewListening(current).catch(() => log.warn("Could not renew the meta webhook subscription."));
          continue;
        }
        const grant: Grant = await this.decryptGrant(provider, current.grant);
        if (!refreshDue(provider, grant, now)) continue;
        // Passing the current token as rejected forces a refresh even while it is still valid.
        await this.access(provider, grant.accessToken);
        log.info(`Renewed the ${provider} connection.`);
      } catch (error) {
        if (error instanceof DomainError && error.code === "conflict") continue;
        if (!(error instanceof ProviderRejectedError)) {
          log.warn(`Could not renew the ${provider} connection; retrying next hour.`);
          continue;
        }
        const latest: StoredConnection | null = await this.currentConnection(provider);
        if (latest) await this.save(provider, { ...latest, checkedAt: now, error: reconnectMessage(provider) });
        log.warn(`The ${provider} connection was turned down by the provider: the user must reconnect.`);
      }
    }
  }

  async disconnect(provider: SocialProvider): Promise<void> {
    await this.withConnection(provider, async () => {
      const linked: boolean = (await this.read(provider)) !== null;
      await this.settingsRepo.delete(`connection.${provider}`);
      // A linked Meta Page filled the tenant's Meta keys: unlinking clears them.
      if (provider === "meta" && linked && this.tenantKeys)
        await this.tenantKeys.update({ META_ACCESS_TOKEN: null, META_PAGE_ID: null, META_IG_USER_ID: null });
      if (provider === "meta") await this.webhookAccounts?.replace("meta", [], false);
    });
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

  private async read(provider: SocialProvider): Promise<StoredConnection | null> {
    const stored: string | null = await this.settingsRepo.get(`connection.${provider}`);
    return stored ? JSON.parse(stored) : null;
  }

  private async save(provider: SocialProvider, record: StoredConnection): Promise<void> {
    await this.settingsRepo.set(`connection.${provider}`, JSON.stringify(record));
  }

  /** `previousRefresh`: Google keeps the refresh token on refresh and omits it from the response; TikTok rotates it. */
  private async exchange(
    provider: SocialProvider,
    params: Record<string, string>,
    previousRefresh?: string,
  ): Promise<Grant> {
    const config: Config["socialOAuth"][SocialProvider] = this.config.socialOAuth[provider];
    const { clientParam, token }: ProviderSpec = providers[provider];
    const response: JsonObject = await this.oauthJson(token, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ [clientParam]: config.clientId, client_secret: config.clientSecret, ...params }),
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
      refreshExpiresAt:
        typeof response.refresh_expires_in === "number" ? now + response.refresh_expires_in * 1000 : null,
    };
  }

  private async account(provider: SocialProvider, token: string): Promise<Account> {
    const headers: Record<string, string> = { Authorization: `Bearer ${token}` };
    if (provider === "youtube") {
      const items: JsonValue | undefined = (await this.oauthJson(YOUTUBE_CHANNEL_URL, { headers })).items;
      const channel: JsonObject = asJsonObject(Array.isArray(items) ? items[0] : undefined);
      const title: JsonValue | undefined = asJsonObject(channel.snippet).title;
      if (typeof channel.id !== "string" || !channel.id) throw new Error("This Google account has no YouTube channel.");
      return { id: channel.id, name: typeof title === "string" && title ? title : "YouTube" };
    }
    const body: JsonObject = await this.oauthJson(TIKTOK_PROFILE_URL, { headers });
    const user: JsonObject = asJsonObject(asJsonObject(body.data).user);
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
    if (!response.ok) {
      const body: JsonObject = asJsonObject(await response.json().catch(() => null));
      if (isGrantRejection(response.status, body)) throw new ProviderRejectedError(response.status);
      throw new Error(`Provider request failed (HTTP ${response.status}).`);
    }
    return asJsonObject(await response.json());
  }

  private async encryptionKey(): Promise<CryptoKey> {
    const material: ArrayBuffer = await crypto.subtle.digest(
      "SHA-256",
      new TextEncoder().encode("social-oauth:" + this.config.appSecret),
    );
    return crypto.subtle.importKey("raw", material, "AES-GCM", false, ["encrypt", "decrypt"]);
  }

  /** v2 binds the tenant, the provider and the app's client; v1 (before multi-tenancy) only the last two. */
  private encryptionParams(
    provider: SocialProvider,
    iv: Uint8Array<ArrayBuffer>,
    version: "v1" | "v2" = "v2",
  ): { name: "AES-GCM"; iv: Uint8Array<ArrayBuffer>; additionalData: Uint8Array<ArrayBuffer> } {
    const clientId: string = this.config.socialOAuth[provider].clientId;
    const bound: string = version === "v2" ? `${this.tenantId}:${provider}:${clientId}` : `${provider}:${clientId}`;
    return { name: "AES-GCM", iv, additionalData: new TextEncoder().encode(bound) };
  }

  private async encrypt(provider: SocialProvider, grant: Grant): Promise<string> {
    const iv: Uint8Array<ArrayBuffer> = randomBytes(12);
    const encrypted: ArrayBuffer = await crypto.subtle.encrypt(
      this.encryptionParams(provider, iv),
      await this.encryptionKey(),
      new TextEncoder().encode(JSON.stringify(grant)),
    );
    return `v2.${b64u(iv)}.${b64u(new Uint8Array(encrypted))}`;
  }

  private async decryptGrant(provider: SocialProvider, stored: string): Promise<Grant> {
    const [version, iv, encrypted]: string[] = stored.split(".");
    if ((version !== "v1" && version !== "v2") || !iv || !encrypted) throw new Error("Invalid stored OAuth grant.");
    // v1 grants (the owner's, from before multi-tenancy) are rewritten as v2 on their next refresh.
    const bytes: ArrayBuffer = await crypto.subtle.decrypt(
      this.encryptionParams(provider, unb64u(iv), version),
      await this.encryptionKey(),
      unb64u(encrypted),
    );
    const grant: JsonObject = asJsonObject(JSON.parse(new TextDecoder().decode(bytes)));
    // Meta keeps no refresh token (its Page tokens do not expire); TikTok and Google always have one.
    if (typeof grant.accessToken !== "string" || !grant.accessToken)
      throw new Error("Stored grant has no OAuth credentials.");
    return {
      accessToken: grant.accessToken,
      refreshToken: typeof grant.refreshToken === "string" ? grant.refreshToken : "",
      scope: typeof grant.scope === "string" ? grant.scope : null,
      expiresAt: typeof grant.expiresAt === "number" ? grant.expiresAt : null,
      refreshExpiresAt: typeof grant.refreshExpiresAt === "number" ? grant.refreshExpiresAt : null,
    };
  }
}

/** TikTok: renew when the day-long access token has under 2 hours left. Google: renew once a day (access tokens last an hour and are otherwise renewed on use). */
function refreshDue(provider: SocialProvider, grant: Grant, now: number): boolean {
  if (!grant.expiresAt) return true;
  if (provider === "youtube") return now - grant.expiresAt > 23 * HOUR;
  return grant.expiresAt - now < 2 * HOUR;
}

function reconnectMessage(provider: SocialProvider): string {
  const name: string = provider === "tiktok" ? "TikTok" : provider === "youtube" ? "YouTube" : "Meta";
  return `${name} turned down the saved login. Reconnect ${name}.`;
}

function withoutError(record: StoredConnection): Omit<StoredConnection, "error"> {
  const { error: _error, ...rest }: StoredConnection = record;
  return rest;
}

function metaAccount(page: MetaPage): Account {
  return { id: page.id, name: pageChoice(page).name };
}

function pageChoice(page: MetaPage): PageChoice {
  return { id: page.id, name: page.instagram?.username ? `${page.name} · @${page.instagram.username}` : page.name };
}

function isSecureCallback(provider: SocialProvider, url: URL): boolean {
  if (url.protocol === "https:") return true;
  // Plain HTTP only on a loopback host with an explicit port (a local server), never on a LAN or public host.
  return providers[provider].localHttp && url.protocol === "http:" && isLoopback(url) && url.port !== "";
}

function hasVideoScope(grant: Grant): boolean {
  return grant.scope?.split(/[, ]+/).includes("video.list") ?? false;
}
