import {
  buildAccountsModule,
  LEGACY_TENANT_ID,
  LogMailer,
  ResendMailer,
  type AccountsModule,
  type Mailer,
  type TenantKeyInfo,
  type TenantKeys,
} from "@/modules/accounts";
import { PublicationScheduleImpl, stalePublishingCutoff } from "@/modules/publishing";
import { LogRepoImpl } from "@/modules/settings";
import { DAY, type Clock } from "@/modules/shared/domain/port/clock";
import type { Log } from "@/modules/shared/domain/port/logger";
import type { Config } from "@/modules/shared/domain/valueobject/config";
import { errorMessage } from "@/modules/shared/domain/util/error-message";
import { AppLogger } from "@/modules/shared/infra/logging/app-logger";
import { DbSink } from "@/modules/shared/infra/logging/db-sink";
import { buildContainer, RETENTION_DAYS, type Container } from "./build";
import type { Runtime } from "./runtime";
import { tenantConfig } from "./tenant-config";
import type { WebhookDelivery } from "@/plugins/model/webhook-delivery";
import { PLUGINS, pluginKeyDefs } from "@/plugins/registry";

export type Platform = ReturnType<typeof buildPlatform>;

/** Tenant containers kept per copy of the app (each holds a few clients; rebuilt on a key change). */
const MAX_CACHED_TENANTS = 32;

type CachedTenant = { keysVersion: number; container: Promise<Container> };

/**
 * What every tenant shares: the database and media store of the runtime, accounts (sign-up, login, sessions,
 * password resets, encrypted API keys) and the cross-tenant background work. Each tenant's own app is a container
 * from buildContainer, built on first use and cached per copy of the app.
 */
export function buildPlatform(config: Config, runtime: Runtime) {
  if (!config.appSecret)
    throw new Error("APP_SECRET is empty: add it to ~/ai-persona/.env (Mac) or run npm run cf:secrets (Cloudflare)");
  const clock: Clock = { now: () => Date.now() };
  const platformLogRepo: LogRepoImpl = new LogRepoImpl(runtime.database, null);
  /** Platform lines: console / file / Workers Logs, and the database without a tenant (never shown to tenants). */
  const log: Log = new AppLogger([...runtime.logSinks, new DbSink(platformLogRepo)], clock.now);
  const consoleLog: Log = new AppLogger(runtime.logSinks, clock.now);
  const mailer: Mailer =
    runtime.mailer ??
    (config.mail.resendApiKey && config.mail.from
      ? new ResendMailer(config.mail.resendApiKey, config.mail.from)
      : new LogMailer(consoleLog));
  const accounts: AccountsModule = buildAccountsModule({
    database: runtime.database,
    clock,
    log,
    mailer,
    appSecret: config.appSecret,
    passwordRounds: runtime.passwordRounds,
    signupOpen: config.signupOpen,
    keyDefs: pluginKeyDefs(),
  });
  const cache: Map<string, CachedTenant> = new Map();

  function invalidate(tenantId: string): void {
    cache.delete(tenantId);
    accounts.accountService.forgetCachedSessions(tenantId);
  }

  async function build(tenantId: string): Promise<Container> {
    const legacy: boolean = tenantId === LEGACY_TENANT_ID;
    const [keys, disabledIds]: [TenantKeys, string[]] = await Promise.all([
      accounts.tenantKeyService.values(tenantId),
      accounts.tenantIntegrationRepo.disabled(tenantId),
    ]);
    const disabledPlugins: ReadonlySet<string> = new Set(disabledIds);
    // A plugin that is off gives the core none of its keys (Meta's page ID, the Gemini key, ...).
    const enabledKeys: TenantKeys = { ...keys };
    for (const plugin of PLUGINS)
      if (disabledPlugins.has(plugin.manifest.id))
        for (const field of plugin.manifest.credentials) delete enabledKeys[field.name];
    const container: Container = buildContainer(tenantConfig(config, enabledKeys, legacy), runtime, {
      id: tenantId,
      legacy,
      keyValues: enabledKeys,
      disabledPlugins,
      setPluginEnabled: async (pluginId: string, enabled: boolean): Promise<void> => {
        await accounts.tenantIntegrationRepo.setEnabled(tenantId, pluginId, enabled, clock.now());
        invalidate(tenantId);
      },
      webhookAccounts: {
        replace: (pluginId: string, accountIds: readonly string[], live: boolean): Promise<void> =>
          accounts.webhookAccountRepo.replace(tenantId, pluginId, accountIds, live, clock.now()),
        live: (): Promise<boolean> => accounts.webhookAccountRepo.live(tenantId),
      },
      keys: {
        list: (): Promise<TenantKeyInfo[]> => accounts.tenantKeyService.list(tenantId),
        set: async (name: string, value: string): Promise<void> => {
          await accounts.tenantKeyService.set(tenantId, name, value);
          invalidate(tenantId);
        },
        remove: async (name: string): Promise<void> => {
          await accounts.tenantKeyService.remove(tenantId, name);
          invalidate(tenantId);
        },
        update: async (values: Record<string, string | null>): Promise<void> => {
          await accounts.tenantKeyService.update(tenantId, values);
          invalidate(tenantId);
        },
      },
    });
    await container.tuningService.load();
    return container;
  }

  /**
   * The container of one tenant. keysVersion comes with the session (one query); background jobs leave it out and
   * the tenant row is read, so a key changed on another copy of the app is picked up.
   */
  async function tenantContainer(tenantId: string, keysVersion?: number): Promise<Container> {
    const version: number =
      keysVersion ??
      (await accounts.tenantRepo.find(tenantId))?.keysVersion ??
      (() => {
        throw new Error(`Unknown tenant ${tenantId}`);
      })();
    const cached: CachedTenant | undefined = cache.get(tenantId);
    if (cached && cached.keysVersion === version) {
      cache.delete(tenantId); // most recently used last
      cache.set(tenantId, cached);
      return cached.container;
    }
    const entry: CachedTenant = {
      keysVersion: version,
      container: build(tenantId).catch((error) => {
        if (cache.get(tenantId) === entry) cache.delete(tenantId);
        throw error;
      }),
    };
    cache.set(tenantId, entry);
    while (cache.size > MAX_CACHED_TENANTS) {
      const oldest: string | undefined = cache.keys().next().value;
      if (oldest === undefined) break;
      cache.delete(oldest);
    }
    return entry.container;
  }

  /** A new tenant starts with the starter style presets. */
  async function onSignup(tenantId: string): Promise<void> {
    try {
      await (await tenantContainer(tenantId)).personaLibraryService.seedStarterPresets();
    } catch (error) {
      log.warn(`Starter presets for a new account: ${errorMessage(error)}`, { tenant: tenantId });
    }
  }

  /**
   * Verified webhook events, to every tenant that linked the account and has the plugin on. One tenant failing does not
   * stop the others; the error is thrown at the end, so the provider sends the events again.
   */
  async function receiveWebhook(pluginId: string, deliveries: readonly WebhookDelivery[]): Promise<void> {
    let failure: Error | null = null;
    for (const { accountId, events } of deliveries) {
      for (const tenantId of await accounts.webhookAccountRepo.tenantsOf(pluginId, accountId)) {
        try {
          const container: Container = await tenantContainer(tenantId);
          if (container.integrations.enabled(pluginId)) await container.inboxService.receive(accountId, events);
        } catch (error) {
          failure = new Error(errorMessage(error));
          log.error(`Webhook ${pluginId}: ${failure.message}`, { tenant: tenantId });
        }
      }
    }
    if (failure) throw failure;
  }

  /** Tenants with a scheduled post due, or a post stuck in "publishing" (one index-only query). */
  function tenantsWithDuePublications(now: number = clock.now()): Promise<string[]> {
    return new PublicationScheduleImpl(runtime.database).tenantsDueOrStale(now, stalePublishingCutoff(now));
  }

  /** Hourly, once for all tenants: the app log, expired sessions and reset links. Tenants prune their own data. */
  async function housekeeping(): Promise<void> {
    await platformLogRepo.prune(clock.now() - RETENTION_DAYS.logs * DAY);
    await accounts.accountService.prune();
  }

  async function healthCheck(): Promise<void> {
    await runtime.database.get("SELECT 1");
  }

  /** Waits for log lines still being written (Cloudflare stops a Worker once it answers). */
  async function flush(): Promise<void> {
    const containers: PromiseSettledResult<Container>[] = await Promise.allSettled(
      [...cache.values()].map((entry) => entry.container),
    );
    await Promise.all([
      log.flush?.(),
      ...containers.map((result) => (result.status === "fulfilled" ? result.value.log.flush?.() : undefined)),
    ]);
  }

  return {
    runtime: runtime.name,
    config,
    log,
    accountService: accounts.accountService,
    tenantKeyService: accounts.tenantKeyService,
    tenantIds: (): Promise<string[]> => accounts.tenantRepo.listIds(),
    tenantContainer,
    invalidate,
    onSignup,
    receiveWebhook,
    tenantsWithDuePublications,
    housekeeping,
    healthCheck,
    flush,
  };
}
