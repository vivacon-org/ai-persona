import type { Clock } from "@/modules/shared/domain/port/clock";
import type { OAuthProvider } from "@/modules/shared/domain/port/oauth-provider";
import type { SettingsRepo } from "@/modules/shared/domain/port/settings-repo";
import type { Config } from "@/modules/shared/domain/valueobject/config";
import type { Database } from "@/modules/shared/infra/persistence/model/database";
import type { LogRepo } from "./domain/port/log-repo";
import type { PersonaRepo } from "./domain/port/persona-repo";
import type { TenantKeyWriter } from "./domain/port/tenant-key-writer";
import type { WebhookAccountWriter } from "./domain/port/webhook-account-writer";
import { LogService } from "./domain/service/logs";
import { TuningService } from "./domain/service/tuning";
import { PersonaRepoImpl } from "./infra/persistence/persona-repo-impl";
import { LogRepoImpl } from "./infra/persistence/log-repo-impl";
import { SettingsRepoImpl } from "./infra/persistence/settings-repo-impl";
import { SocialOAuth } from "./infra/client/social-oauth";

export type SettingsModule = {
  settingsRepo: SettingsRepo;
  personaRepo: PersonaRepo;
  tuningService: TuningService;
  logService: LogService;
  socialOAuthService: SocialOAuth;
};

/** What the settings module needs from the rest of the app. */
export type SettingsModuleDeps = {
  database: Database;
  /** Every repository reads and writes this tenant's rows only. */
  tenantId: string;
  /** This tenant's config (its own API keys and settings). */
  config: Config;
  clock: Clock;
  /** Called after the tuning settings are loaded or saved. */
  onTuningChange: () => void;
  /** The tenant's encrypted API keys: an account that works through keys is saved there. */
  tenantKeys?: TenantKeyWriter;
  webhookAccounts?: WebhookAccountWriter;
  /** Every provider a user can link an account of, from the plugins. */
  oauthProviders: readonly OAuthProvider[];
  /** The tenant's saved keys. */
  keys: Readonly<Partial<Record<string, string>>>;
};

/** Wires one tenant's settings, persona text, tuning, connections and app log. */
export function buildSettingsModule({
  database,
  tenantId,
  config,
  clock,
  onTuningChange,
  tenantKeys,
  webhookAccounts,
  oauthProviders,
  keys,
}: SettingsModuleDeps): SettingsModule {
  const settingsRepo: SettingsRepoImpl = new SettingsRepoImpl(database, tenantId);
  const logRepo: LogRepo = new LogRepoImpl(database, tenantId);
  const logService: LogService = new LogService(logRepo);
  const personaRepo: PersonaRepo = new PersonaRepoImpl(settingsRepo);
  const tuningService: TuningService = new TuningService(settingsRepo, config, onTuningChange, clock.now);
  return {
    settingsRepo,
    personaRepo,
    tuningService,
    logService,
    socialOAuthService: new SocialOAuth({
      settingsRepo,
      config,
      providers: oauthProviders,
      tenantId,
      tenantKeys: tenantKeys ?? null,
      webhookAccounts: webhookAccounts ?? null,
      keys,
    }),
  };
}
