import type { PersonaKeyWriter } from "@/modules/settings/domain/port/persona-key-writer";
import type { WebhookAccountWriter } from "@/modules/settings/domain/port/webhook-account-writer";
import type { SettingsRepoImpl } from "@/modules/settings/infra/persistence/settings-repo-impl";
import { DAY } from "@/modules/shared/domain/port/clock";
import type { Log } from "@/modules/shared/domain/port/logger";
import type { OAuthProvider } from "@/modules/shared/domain/port/oauth-provider";
import { asJsonObject } from "@/modules/shared/domain/util/json-object";
import type { Config } from "@/modules/shared/domain/valueobject/config";
import { DomainError } from "@/modules/shared/domain/valueobject/domain-error";
import type { JsonObject } from "@/modules/shared/domain/valueobject/json-value";
import type { OAuthAccount } from "@/modules/shared/domain/valueobject/oauth-account";
import type { OAuthApp } from "@/modules/shared/domain/valueobject/oauth-app";
import type { OAuthContext } from "@/modules/shared/domain/valueobject/oauth-context";
import type { OAuthGrant } from "@/modules/shared/domain/valueobject/oauth-grant";
import type { OAuthLink } from "@/modules/shared/domain/valueobject/oauth-link";
import { ProviderRejectedError } from "@/modules/shared/domain/valueobject/provider-rejected-error";
import { isLoopback } from "@/modules/shared/infra/client/oauth-code-flow";
import { socialCallbackPath } from "@/modules/shared/infra/client/social-urls";
import { b64u, randomBytes, Signer, unb64u } from "@/modules/shared/infra/config/secrets";

type AccountName = { id: string; name: string };
/**
 * checkedAt: last keep-alive (refresh or check); error: the provider turned the grant down, the user must reconnect.
 * pages: the accounts the user can switch to, without their tokens (the name is from when only Meta had several).
 */
type StoredConnection = {
  account: AccountName | null;
  clientId: string;
  grant: string;
  pages?: AccountName[];
  checkedAt?: number;
  error?: string;
};

export type SocialConnection = {
  provider: string;
  /** Only for the operator: the URL to register in the provider's console (null when it would not be accepted). */
  callbackUrl: string | null;
  configured: boolean;
  canRemove: boolean;
  account: AccountName | null;
  /** Other accounts the same consent covers, to switch to (account.id is the one in use). */
  choices?: AccountName[];
  /** Set when the provider turned the saved grant down: the user must reconnect. */
  error: string | null;
};

export type SocialOAuthDeps = {
  settingsRepo: SettingsRepoImpl;
  config: Config;
  /** Every provider a user can delegate access to; each comes from its plugin. */
  providers: readonly OAuthProvider[];
  /** Bound into every grant's encryption, so a grant copied to another persona does not decrypt. */
  personaId: string;
  /** Where an account that works through keys saves them. */
  personaKeys: PersonaKeyWriter | null;
  webhookAccounts: WebhookAccountWriter | null;
  /** The persona's saved keys. */
  keys: Readonly<Partial<Record<string, string>>>;
  fetcher?: typeof fetch;
};

const NO_APP: OAuthApp = { clientId: "", clientSecret: "", redirectUri: "" };

/** Accounts linked by consent, for any provider: state, locks, encryption, storage and renewal. */
export class SocialOAuth {
  private signer: Signer;
  private config: Config;
  private settingsRepo: SettingsRepoImpl;
  private personaId: string;
  private fetcher: typeof fetch;

  constructor(private deps: SocialOAuthDeps) {
    this.config = deps.config;
    this.settingsRepo = deps.settingsRepo;
    this.personaId = deps.personaId;
    this.fetcher = deps.fetcher ?? ((input, init) => fetch(input, init));
    this.signer = new Signer(deps.config.appSecret);
  }

  get providerIds(): string[] {
    return this.deps.providers.map((provider) => provider.id);
  }

  callback(provider: string): URL | null {
    const url: URL | null = URL.parse(this.app(provider).redirectUri);
    if (!url || url.pathname !== socialCallbackPath(provider) || url.search || url.hash || url.username || url.password)
      return null;
    return isSecureCallback(url) ? url : null;
  }

  configured(provider: string): boolean {
    const { clientId, clientSecret }: OAuthApp = this.app(provider);
    return Boolean(clientId && clientSecret && this.callback(provider));
  }

  /** operator: include the callback URL to register (server setup); other users never see setup details. */
  async status(origin: string, operator: boolean = false): Promise<SocialConnection[]> {
    return Promise.all(
      this.providerIds.map(async (provider) => {
        const record: StoredConnection | null = await this.read(provider);
        const configuredCallback: URL | null = this.callback(provider);
        const callbackUrl: URL = configuredCallback ?? new URL(socialCallbackPath(provider), origin);
        return {
          provider,
          callbackUrl: operator && isSecureCallback(callbackUrl) ? callbackUrl.href : null,
          configured: this.configured(provider) && configuredCallback?.origin === origin,
          canRemove: record !== null,
          account: record?.clientId === this.app(provider).clientId ? record.account : null,
          ...(record?.pages ? { choices: record.pages } : {}),
          error: record?.error ?? null,
        };
      }),
    );
  }

  /** A per-login verifier derived from the session-bound random state, never exposed in the browser. */
  private async verifier(provider: OAuthProvider, state: string): Promise<string | null> {
    const callback: URL | null = this.callback(provider.id);
    if (!callback || !provider.usesPkce(callback)) return null;
    return this.signer.sign(`desktop-pkce:${this.personaId}:${provider.id}:${callback.href}:${state}`);
  }

  async authorize(id: string, state: string): Promise<string> {
    const provider: OAuthProvider = this.provider(id);
    return provider.authorizeUrl(this.context(id), state, await this.verifier(provider, state));
  }

  async connect(id: string, code: string, state: string): Promise<void> {
    const provider: OAuthProvider = this.provider(id);
    await this.withConnection(id, async () => {
      const link: OAuthLink = await provider.connect(this.context(id), code, await this.verifier(provider, state));
      await this.save(id, {
        account: nameOf(link.account),
        clientId: this.app(id).clientId,
        grant: await this.encrypt(id, link.grant),
        ...(provider.accounts ? { pages: link.accounts.map(nameOf) } : {}),
      });
      await this.use(provider, link.account);
    });
  }

  /** Switches to another account the same consent covers. */
  async selectAccount(id: string, accountId: string): Promise<void> {
    const provider: OAuthProvider = this.provider(id);
    await this.withConnection(id, async () => {
      const current: StoredConnection | null = await this.currentConnection(id);
      if (!current || !provider.accounts) throw new DomainError(`Connect ${provider.name} first.`, "not_found");
      const accounts: OAuthAccount[] = await provider.accounts(
        this.context(id),
        await this.decryptGrant(id, current.grant),
      );
      const account: OAuthAccount | undefined = accounts.find((candidate) => candidate.id === accountId);
      if (!account) throw new DomainError("That account is not shared with this app.", "not_found");
      await this.save(id, {
        ...withoutError(current),
        account: nameOf(account),
        pages: accounts.map(nameOf),
        checkedAt: Date.now(),
      });
      await this.use(provider, account);
    });
  }

  /** Saves the keys an account works through (one transaction, so a job never sees half of them) and listens to it. */
  private async use(provider: OAuthProvider, account: OAuthAccount): Promise<void> {
    if (account.keys) {
      if (!this.deps.personaKeys) throw new Error(`${provider.name} keys cannot be saved here.`);
      await this.deps.personaKeys.update(account.keys);
    }
    await this.listen(provider, account);
  }

  /**
   * Sends this account's comments to the persona's inbox. The account comes from the provider's own answer about the
   * user, never from an id somebody typed. If the provider refuses, the link still works and comments arrive by sync.
   */
  private async listen(provider: OAuthProvider, account: OAuthAccount): Promise<void> {
    if (!this.deps.webhookAccounts || !provider.subscribe || !account.webhookIds) return;
    const context: OAuthContext = this.context(provider.id);
    const live: boolean =
      context.webhooksOn &&
      (await provider.subscribe(context, account).then(
        () => true,
        () => false,
      ));
    await this.deps.webhookAccounts.replace(provider.id, account.webhookIds, live);
  }

  /** Daily: subscribes accounts linked before webhooks were turned on, and repairs a lost subscription. */
  private async renewListening(provider: OAuthProvider, current: StoredConnection): Promise<void> {
    const context: OAuthContext = this.context(provider.id);
    if (!context.webhooksOn || !this.deps.webhookAccounts || !provider.accounts) return;
    const accounts: OAuthAccount[] = await provider.accounts(
      context,
      await this.decryptGrant(provider.id, current.grant),
    );
    const account: OAuthAccount | undefined = accounts.find((candidate) => candidate.id === current.account?.id);
    if (account) await this.listen(provider, account);
  }

  /** Whether this persona has linked an account with the server's current app (no network call). */
  async linked(provider: string): Promise<boolean> {
    return (await this.currentConnection(provider)) !== null;
  }

  /** The permissions the linked account gave (no network call); null when none is linked or they are not known. */
  async scope(provider: string): Promise<string | null> {
    const current: StoredConnection | null = await this.currentConnection(provider);
    return current ? (await this.decryptGrant(provider, current.grant)).scope : null;
  }

  /** A valid access token for the linked account (refreshed when near expiry or when `rejected` was turned down). */
  async token(
    provider: string,
    rejected?: string,
  ): Promise<{ token: string; expiresAt: number | null; scope: string | null } | null> {
    const grant: OAuthGrant | null = await this.access(provider, rejected);
    return grant ? { token: grant.accessToken, expiresAt: grant.expiresAt, scope: grant.scope } : null;
  }

  private async currentConnection(provider: string): Promise<StoredConnection | null> {
    const stored: StoredConnection | null = await this.read(provider);
    return stored?.clientId === this.app(provider).clientId ? stored : null;
  }

  private async access(id: string, rejected?: string): Promise<OAuthGrant | null> {
    const usable: (grant: OAuthGrant) => boolean = (grant) =>
      !!grant.expiresAt && grant.expiresAt > Date.now() + 60000 && grant.accessToken !== rejected;
    // A still-valid token needs no lock: only a refresh writes.
    const first: StoredConnection | null = await this.currentConnection(id);
    if (!first) return null;
    const unlocked: OAuthGrant = await this.decryptGrant(id, first.grant);
    const { renewal }: OAuthProvider = this.provider(id);
    if (!renewal || usable(unlocked)) return unlocked;
    return this.withConnection(id, async () => {
      const current: StoredConnection | null = await this.currentConnection(id);
      if (!current) return null;
      const saved: OAuthGrant = await this.decryptGrant(id, current.grant);
      // Another request may have refreshed it while this one waited for the lock.
      if (usable(saved) && saved.accessToken !== unlocked.accessToken) return saved;
      const grant: OAuthGrant = await renewal.renew(this.context(id), saved);
      grant.scope ??= saved.scope;
      // Persist rotated credentials before making any further requests.
      await this.save(id, {
        ...withoutError(current),
        grant: await this.encrypt(id, grant),
        checkedAt: Date.now(),
      });
      return grant;
    });
  }

  /**
   * Hourly, per persona: renews linked tokens before they expire, so a grant never lapses for lack of use, and checks
   * once a day the grants that do not expire but can be revoked. A grant the provider turns down is flagged for
   * Settings; network errors are only logged and retried next hour.
   * include: providers whose integration is on (a turned-off one is left alone).
   */
  async keepAlive(log: Log, include: (provider: string) => boolean = () => true): Promise<void> {
    const now: number = Date.now();
    for (const provider of this.deps.providers.filter(({ id }) => include(id))) {
      const { id, renewal }: OAuthProvider = provider;
      const current: StoredConnection | null = await this.currentConnection(id);
      const checkedToday: boolean = Boolean(current?.checkedAt && now - current.checkedAt < DAY);
      // A flagged connection is retried once a day, in case the provider's answer was a mistake.
      if (!current || (current.error && checkedToday)) continue;
      try {
        if (!renewal) {
          if (checkedToday || !(await provider.check?.(this.context(id)))) continue;
          await this.save(id, { ...withoutError(current), checkedAt: now });
          await this.renewListening(provider, current).catch(() =>
            log.warn(`Could not renew the ${id} webhook subscription.`),
          );
          continue;
        }
        const grant: OAuthGrant = await this.decryptGrant(id, current.grant);
        if (!renewal.due(grant, now)) continue;
        // Passing the current token as rejected forces a refresh even while it is still valid.
        await this.access(id, grant.accessToken);
        log.info(`Renewed the ${id} connection.`);
      } catch (error) {
        if (error instanceof DomainError && error.code === "conflict") continue;
        if (!(error instanceof ProviderRejectedError)) {
          log.warn(`Could not renew the ${id} connection; retrying next hour.`);
          continue;
        }
        const latest: StoredConnection | null = await this.currentConnection(id);
        const message: string = `${provider.name} turned down the saved login. Reconnect ${provider.name}.`;
        if (latest) await this.save(id, { ...latest, checkedAt: now, error: message });
        log.warn(`The ${id} connection was turned down by the provider: the user must reconnect.`);
      }
    }
  }

  async disconnect(id: string): Promise<void> {
    const provider: OAuthProvider = this.provider(id);
    await this.withConnection(id, async () => {
      const linked: boolean = (await this.read(id)) !== null;
      await this.settingsRepo.delete(`connection.${id}`);
      // A linked account that filled the persona's keys: unlinking clears them. Pasted keys stay.
      if (linked && provider.accountKeys)
        await this.deps.personaKeys?.update(Object.fromEntries(provider.accountKeys.map((name) => [name, null])));
      if (provider.subscribe) await this.deps.webhookAccounts?.replace(id, [], false);
    });
  }

  private provider(id: string): OAuthProvider {
    const provider: OAuthProvider | undefined = this.deps.providers.find((candidate) => candidate.id === id);
    if (!provider) throw new DomainError("Unknown connection", "not_found");
    return provider;
  }

  private app(id: string): OAuthApp {
    return this.config.socialOAuth[id] ?? NO_APP;
  }

  private context(id: string): OAuthContext {
    return {
      app: this.app(id),
      fetcher: this.fetcher,
      webhooksOn: Boolean(this.config.webhooks[id]?.verifyToken),
      keys: this.deps.keys,
    };
  }

  private async withConnection<Result>(provider: string, action: () => Promise<Result>): Promise<Result> {
    const lockKey: string = `lock.connection.${provider}`;
    const lock: string | null = await this.settingsRepo.claim(lockKey, 60_000);
    if (!lock) throw new DomainError("A connection update is already in progress. Try again shortly.", "conflict");
    try {
      return await action();
    } finally {
      await this.settingsRepo.release(lockKey, lock);
    }
  }

  private async read(provider: string): Promise<StoredConnection | null> {
    const stored: string | null = await this.settingsRepo.get(`connection.${provider}`);
    return stored ? JSON.parse(stored) : null;
  }

  private async save(provider: string, record: StoredConnection): Promise<void> {
    await this.settingsRepo.set(`connection.${provider}`, JSON.stringify(record));
  }

  private async encryptionKey(): Promise<CryptoKey> {
    const material: ArrayBuffer = await crypto.subtle.digest(
      "SHA-256",
      new TextEncoder().encode("social-oauth:" + this.config.appSecret),
    );
    return crypto.subtle.importKey("raw", material, "AES-GCM", false, ["encrypt", "decrypt"]);
  }

  /** v2 binds the persona, the provider and the app's client; v1 (before multi-tenancy) only the last two. */
  private encryptionParams(
    provider: string,
    iv: Uint8Array<ArrayBuffer>,
    version: "v1" | "v2" = "v2",
  ): { name: "AES-GCM"; iv: Uint8Array<ArrayBuffer>; additionalData: Uint8Array<ArrayBuffer> } {
    const clientId: string = this.app(provider).clientId;
    const bound: string = version === "v2" ? `${this.personaId}:${provider}:${clientId}` : `${provider}:${clientId}`;
    return { name: "AES-GCM", iv, additionalData: new TextEncoder().encode(bound) };
  }

  private async encrypt(provider: string, grant: OAuthGrant): Promise<string> {
    const iv: Uint8Array<ArrayBuffer> = randomBytes(12);
    const encrypted: ArrayBuffer = await crypto.subtle.encrypt(
      this.encryptionParams(provider, iv),
      await this.encryptionKey(),
      new TextEncoder().encode(JSON.stringify(grant)),
    );
    return `v2.${b64u(iv)}.${b64u(new Uint8Array(encrypted))}`;
  }

  private async decryptGrant(provider: string, stored: string): Promise<OAuthGrant> {
    const [version, iv, encrypted]: string[] = stored.split(".");
    if ((version !== "v1" && version !== "v2") || !iv || !encrypted) throw new Error("Invalid stored OAuth grant.");
    // v1 grants (the owner's, from before multi-tenancy) are rewritten as v2 on their next refresh.
    const bytes: ArrayBuffer = await crypto.subtle.decrypt(
      this.encryptionParams(provider, unb64u(iv), version),
      await this.encryptionKey(),
      unb64u(encrypted),
    );
    const grant: JsonObject = asJsonObject(JSON.parse(new TextDecoder().decode(bytes)));
    // A provider whose tokens do not expire has no refresh token.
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

function withoutError(record: StoredConnection): Omit<StoredConnection, "error"> {
  const { error: _error, ...rest }: StoredConnection = record;
  return rest;
}

function nameOf({ id, name }: OAuthAccount): AccountName {
  return { id, name };
}

/** HTTPS, or plain HTTP on a loopback host with an explicit port (a local server), never on a LAN or public host. */
function isSecureCallback(url: URL): boolean {
  return url.protocol === "https:" || (url.protocol === "http:" && isLoopback(url) && url.port !== "");
}
