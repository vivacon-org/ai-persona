import type { Clock } from "@/modules/shared/domain/port/clock";
import type { OAuthProvider } from "@/modules/shared/domain/port/oauth-provider";
import type { SettingsRepo } from "@/modules/shared/domain/port/settings-repo";
import type { Config } from "@/modules/shared/domain/valueobject/config";
import type { Database } from "@/modules/shared/infra/persistence/model/database";
import type { LogRepo } from "./domain/port/log-repo";
import type { CharacterRepo } from "./domain/port/character-repo";
import type { PersonaKeyWriter } from "./domain/port/persona-key-writer";
import type { WebhookAccountWriter } from "./domain/port/webhook-account-writer";
import { LogService } from "./domain/service/logs";
import { TuningService } from "./domain/service/tuning";
import { CharacterRepoImpl } from "./infra/persistence/character-repo-impl";
import { LogRepoImpl } from "./infra/persistence/log-repo-impl";
import { SettingsRepoImpl } from "./infra/persistence/settings-repo-impl";
import { SocialOAuth } from "./infra/client/social-oauth";

export type SettingsModule = {
  settingsRepo: SettingsRepo;
  characterRepo: CharacterRepo;
  tuningService: TuningService;
  logService: LogService;
  socialOAuthService: SocialOAuth;
};

/** What the settings module needs from the rest of the app. */
export type SettingsModuleDeps = {
  database: Database;
  /** Every repository reads and writes this persona's rows only. */
  personaId: string;
  /** This persona's config (its own API keys and settings). */
  config: Config;
  clock: Clock;
  /** Called after the tuning settings are loaded or saved. */
  onTuningChange: () => void;
  /** The persona's encrypted API keys: an account that works through keys is saved there. */
  personaKeys?: PersonaKeyWriter;
  webhookAccounts?: WebhookAccountWriter;
  /** Every provider a user can link an account of, from the plugins. */
  oauthProviders: readonly OAuthProvider[];
  /** The persona's saved keys. */
  keys: Readonly<Partial<Record<string, string>>>;
};

/** Wires one persona's settings, character profile, tuning, connections and app log. */
export function buildSettingsModule({
  database,
  personaId,
  config,
  clock,
  onTuningChange,
  personaKeys,
  webhookAccounts,
  oauthProviders,
  keys,
}: SettingsModuleDeps): SettingsModule {
  const settingsRepo: SettingsRepoImpl = new SettingsRepoImpl(database, personaId);
  const logRepo: LogRepo = new LogRepoImpl(database, personaId);
  const logService: LogService = new LogService(logRepo);
  const characterRepo: CharacterRepo = new CharacterRepoImpl(settingsRepo);
  const tuningService: TuningService = new TuningService(settingsRepo, config, onTuningChange, clock.now);
  return {
    settingsRepo,
    characterRepo,
    tuningService,
    logService,
    socialOAuthService: new SocialOAuth({
      settingsRepo,
      config,
      providers: oauthProviders,
      personaId,
      personaKeys: personaKeys ?? null,
      webhookAccounts: webhookAccounts ?? null,
      keys,
    }),
  };
}
