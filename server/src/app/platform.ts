import {
  buildAccountsModule,
  LEGACY_PERSONA_ID,
  LEGACY_USER_ID,
  LogMailer,
  ResendMailer,
  type AccountsModule,
  type FeatureChoices,
  type Mailer,
  type Persona,
  type PersonaKeyInfo,
  type PersonaKeys,
} from "@/modules/accounts";
import { BrowserKeyFinder, type BrowserWorkerService } from "@/modules/browser";
import { PublicationScheduleImpl, stalePublishingCutoff } from "@/modules/publishing";
import { LogRepoImpl } from "@/modules/settings";
import { buildPublicLinkPages } from "@/modules/offers";
import { DAY, type Clock } from "@/modules/shared/domain/port/clock";
import type { Log } from "@/modules/shared/domain/port/logger";
import type { Config } from "@/modules/shared/domain/valueobject/config";
import { errorMessage } from "@/modules/shared/domain/util/error-message";
import { AppLogger } from "@/modules/shared/infra/logging/app-logger";
import { DbSink } from "@/modules/shared/infra/logging/db-sink";
import { buildContainer, RETENTION_DAYS, type Container } from "./build";
import type { Runtime } from "./runtime";
import { personaConfig } from "./persona-config";
import { PersonaEraser } from "./persona-eraser";
import type { WebhookDelivery } from "@/plugins/model/webhook-delivery";
import type { Plugin } from "@/plugins/plugin";
import { PLUGINS, pluginKeyDefs } from "@/plugins/registry";

export type Platform = ReturnType<typeof buildPlatform>;

/**
 * How many personas' containers stay in memory, per copy of the app. Not a limit on customers: any number can sign up,
 * and a persona that fell out is rebuilt on its next request (it reads its keys, switches and settings again).
 * There is a bound because a container holds that persona's clients and decrypted keys, and the hourly jobs touch every
 * persona: without one, memory would grow with the number of customers. 32 is a starting guess, not a measurement:
 * raise it when more personas than that are active at once and the server has memory to spare.
 */
const MAX_CACHED_PERSONAS = 32;

/** How long the hourly job keeps deleting what a deleted persona's last running work may still write. */
const DELETED_PERSONA_WATCH_MS: number = DAY;

type CachedPersona = { keysVersion: number; container: Promise<Container> };

/**
 * What every persona shares: the database and media store of the runtime, accounts (sign-up, login, sessions,
 * password resets, encrypted API keys) and the cross-persona background work. Each persona's own app is a container
 * from buildContainer, built on first use and cached per copy of the app.
 */
export function buildPlatform(config: Config, runtime: Runtime) {
  if (!config.appSecret)
    throw new Error("APP_SECRET is empty: add it to ~/ai-persona/.env (Mac) or run npm run cf:secrets (Cloudflare)");
  const clock: Clock = { now: () => Date.now() };
  const plugins: readonly Plugin[] = runtime.plugins ?? PLUGINS;
  const platformLogRepo: LogRepoImpl = new LogRepoImpl(runtime.database, null);
  /** Platform lines: console / file / Workers Logs, and the database without a persona (never shown to personas). */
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
    keyDefs: pluginKeyDefs(plugins),
  });
  const eraser: PersonaEraser = new PersonaEraser(runtime.database, runtime.media);
  const cache: Map<string, CachedPersona> = new Map();
  /** Log lines of containers that left the cache, until written. */
  const leaving: Set<Promise<void>> = new Set();

  function invalidate(personaId: string): void {
    cache.delete(personaId);
    accounts.accountService.forgetCachedSessions(personaId);
  }

  async function build(personaId: string): Promise<Container> {
    const legacy: boolean = personaId === LEGACY_PERSONA_ID;
    const [persona, keys, disabledIds, featureChoices]: [Persona | null, PersonaKeys, string[], FeatureChoices] =
      await Promise.all([
        accounts.personaRepo.find(personaId),
        accounts.personaKeyService.values(personaId),
        accounts.personaIntegrationRepo.disabled(personaId),
        accounts.personaIntegrationRepo.choices(personaId),
      ]);
    const disabledPlugins: ReadonlySet<string> = new Set(disabledIds);
    // A plugin that is off gives the core none of its keys (Meta's page ID, the Gemini key, ...).
    const enabledKeys: PersonaKeys = { ...keys };
    for (const plugin of plugins)
      if (disabledPlugins.has(plugin.manifest.id))
        for (const field of plugin.manifest.credentials) delete enabledKeys[field.name];
    const container: Container = buildContainer(personaConfig(config, enabledKeys, legacy), runtime, {
      id: personaId,
      legacy,
      operator: legacy || persona?.userId === LEGACY_USER_ID,
      keyValues: enabledKeys,
      disabledPlugins,
      setPluginEnabled: async (pluginId: string, enabled: boolean): Promise<void> => {
        await accounts.personaIntegrationRepo.setEnabled(personaId, pluginId, enabled, clock.now());
        invalidate(personaId);
      },
      featureChoices,
      setFeatureChoice: async (feature, choice): Promise<void> => {
        await accounts.personaIntegrationRepo.setChoice(personaId, feature, choice, clock.now());
        invalidate(personaId);
      },
      webhookAccounts: {
        replace: (pluginId: string, accountIds: readonly string[], live: boolean): Promise<void> =>
          accounts.webhookAccountRepo.replace(personaId, pluginId, accountIds, live, clock.now()),
        live: (): Promise<boolean> => accounts.webhookAccountRepo.live(personaId),
      },
      keys: {
        list: (): Promise<PersonaKeyInfo[]> => accounts.personaKeyService.list(personaId),
        update: async (values: Record<string, string | null>): Promise<void> => {
          for (const changed of await accounts.personaKeyService.update(personaId, values)) invalidate(changed);
        },
      },
    });
    await container.tuningService.load();
    return container;
  }

  /**
   * The container of one persona. keysVersion comes with the session (one query); background jobs leave it out and
   * the persona row is read, so a key changed on another copy of the app is picked up.
   */
  async function personaContainer(personaId: string, keysVersion?: number): Promise<Container> {
    const version: number =
      keysVersion ??
      (await accounts.personaRepo.find(personaId))?.keysVersion ??
      (() => {
        throw new Error(`Unknown persona ${personaId}`);
      })();
    const cached: CachedPersona | undefined = cache.get(personaId);
    if (cached && cached.keysVersion === version) {
      cache.delete(personaId); // most recently used last
      cache.set(personaId, cached);
      return cached.container;
    }
    const entry: CachedPersona = {
      keysVersion: version,
      container: build(personaId).catch((error) => {
        if (cache.get(personaId) === entry) cache.delete(personaId);
        throw error;
      }),
    };
    cache.set(personaId, entry);
    while (cache.size > MAX_CACHED_PERSONAS) {
      const oldest: string | undefined = cache.keys().next().value;
      if (oldest === undefined) break;
      const evicted: CachedPersona | undefined = cache.get(oldest);
      cache.delete(oldest);
      if (!evicted) continue;
      const written: Promise<void> = evicted.container
        .then((container) => container.log.flush?.())
        .catch(() => undefined)
        .finally(() => leaving.delete(written));
      leaving.add(written);
    }
    return entry.container;
  }

  /** A new persona starts with the starter style presets. */
  async function onSignup(personaId: string): Promise<void> {
    try {
      await (await personaContainer(personaId)).characterLibraryService.seedStarterPresets();
    } catch (error) {
      log.warn(`Starter presets for a new account: ${errorMessage(error)}`, { persona: personaId });
    }
  }

  /** A further persona starts like the one it was made from: same providers and app settings, none of its data. */
  async function onNewPersona(personaId: string, fromPersonaId: string): Promise<void> {
    await onSignup(personaId);
    try {
      const [disabled, choices] = await Promise.all([
        accounts.personaIntegrationRepo.disabled(fromPersonaId),
        accounts.personaIntegrationRepo.choices(fromPersonaId),
      ]);
      for (const pluginId of disabled)
        await accounts.personaIntegrationRepo.setEnabled(personaId, pluginId, false, clock.now());
      for (const [feature, choice] of Object.entries(choices))
        await accounts.personaIntegrationRepo.setChoice(personaId, feature, choice, clock.now());
      const from: Container = await personaContainer(fromPersonaId);
      await (await personaContainer(personaId)).tuningService.adopt(await from.tuningService.saved());
    } catch (error) {
      log.warn(`Settings for a new persona: ${errorMessage(error)}`, { persona: personaId });
    }
  }

  /**
   * The persona is already gone for its user, so a failure here is not theirs to solve: housekeeping deletes the rest
   * within the hour.
   */
  async function onPersonaDeleted(personaId: string): Promise<void> {
    invalidate(personaId);
    try {
      await eraser.erase(personaId);
      log.info("Persona deleted", { persona: personaId });
    } catch (error) {
      log.error(`Data of a deleted persona (tried again hourly): ${errorMessage(error)}`, { persona: personaId });
    }
  }

  /** Deletes again what was written for a deleted persona after it was gone, and what could not be deleted then. */
  async function eraseDeletedPersonas(): Promise<void> {
    for (const { id, deletedAt } of await accounts.personaRepo.listDeleted()) {
      try {
        await eraser.erase(id);
        if (clock.now() - deletedAt > DELETED_PERSONA_WATCH_MS) await accounts.personaRepo.forgetDeleted(id);
      } catch (error) {
        log.error(`Data of a deleted persona (tried again hourly): ${errorMessage(error)}`, { persona: id });
      }
    }
  }

  function pendingPosts(personaId: string): Promise<{ scheduled: number; publishing: number }> {
    return new PublicationScheduleImpl(runtime.database).pendingOf(personaId);
  }

  /**
   * Verified webhook events, to every persona that linked the account and has the plugin on. One persona failing does not
   * stop the others; the error is thrown at the end, so the provider sends the events again.
   */
  async function receiveWebhook(pluginId: string, deliveries: readonly WebhookDelivery[]): Promise<void> {
    let failure: Error | null = null;
    for (const { accountId, events } of deliveries) {
      for (const personaId of await accounts.webhookAccountRepo.personasOf(pluginId, accountId)) {
        try {
          const container: Container = await personaContainer(personaId);
          if (container.integrations.enabled(pluginId)) await container.inboxService.receive(accountId, events);
        } catch (error) {
          failure = new Error(errorMessage(error));
          log.error(`Webhook ${pluginId}: ${failure.message}`, { persona: personaId });
        }
      }
    }
    if (failure) throw failure;
  }

  /** What the extension with this key may do, for its persona only; null: no such key. */
  async function browserWorker(key: string): Promise<BrowserWorkerService | null> {
    const personaId: string | null = await new BrowserKeyFinder(runtime.database).personaOf(key);
    return personaId === null ? null : (await personaContainer(personaId)).browserWorkerService;
  }

  /** Personas with a scheduled post due, or a post stuck in "publishing" (one index-only query). */
  function personasWithDuePublications(now: number = clock.now()): Promise<string[]> {
    return new PublicationScheduleImpl(runtime.database).personasDueOrStale(now, stalePublishingCutoff(now));
  }

  /** Hourly, once for all personas: the app log, expired sessions and reset links, deleted personas. Each persona prunes its own data. */
  async function housekeeping(): Promise<void> {
    await platformLogRepo.prune(clock.now() - RETENTION_DAYS.logs * DAY);
    await accounts.accountService.prune();
    await eraseDeletedPersonas();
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
      ...leaving,
      ...containers.map((result) => (result.status === "fulfilled" ? result.value.log.flush?.() : undefined)),
    ]);
  }

  return {
    runtime: runtime.name,
    clientIp: runtime.clientIp ?? ((): null => null),
    requestLimiter: runtime.requestLimiter ?? null,
    userRequestLimiter: runtime.userRequestLimiter ?? null,
    config,
    plugins,
    log,
    accountService: accounts.accountService,
    personasService: accounts.personasService,
    personaKeyService: accounts.personaKeyService,
    throttleService: accounts.throttleService,
    publicLinkPageService: buildPublicLinkPages(runtime.database, clock),
    personaIds: (): Promise<string[]> => accounts.personaRepo.listIds(),
    personaContainer,
    invalidate,
    onSignup,
    onNewPersona,
    onPersonaDeleted,
    pendingPosts,
    receiveWebhook,
    browserWorker,
    personasWithDuePublications,
    housekeeping,
    healthCheck,
    flush,
  };
}
