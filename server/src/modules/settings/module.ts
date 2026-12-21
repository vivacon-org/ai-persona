import type { Clock } from "@/modules/shared/domain/port/clock";
import type { SettingsRepo } from "@/modules/shared/domain/port/settings-repo";
import type { Config } from "@/modules/shared/domain/valueobject/config";
import type { Database } from "@/modules/shared/infra/persistence/model/database";
import type { AuthService } from "./domain/port/auth-service";
import type { LogRepo } from "./domain/port/log-repo";
import type { PersonaRepo } from "./domain/port/persona-repo";
import { LogService } from "./domain/service/logs";
import { TuningService } from "./domain/service/tuning";
import { PersonaRepoImpl } from "./infra/persistence/persona-repo-impl";
import { LogRepoImpl } from "./infra/persistence/log-repo-impl";
import { SettingsRepoImpl } from "./infra/persistence/settings-repo-impl";
import { Auth } from "./infra/security/auth";
import { SocialOAuth } from "./infra/client/social-oauth";

export type SettingsModule = {
  settingsRepo: SettingsRepo;
  personaRepo: PersonaRepo;
  authService: AuthService;
  tuningService: TuningService;
  logService: LogService;
  socialOAuthService: SocialOAuth;
};

/** What the settings module needs from the rest of the app. */
export type SettingsModuleDeps = {
  database: Database;
  config: Config;
  clock: Clock;
  /** Password hashing cost for this runtime. */
  passwordRounds: number;
  /** Called after the tuning settings are loaded or saved. */
  onTuningChange: () => void;
};

/** Wires settings, persona, auth, tuning, and app logs. */
export function buildSettingsModule({
  database,
  config,
  clock,
  passwordRounds,
  onTuningChange,
}: SettingsModuleDeps): SettingsModule {
  const settingsRepo: SettingsRepoImpl = new SettingsRepoImpl(database);
  const logRepo: LogRepo = new LogRepoImpl(database);
  const logService: LogService = new LogService(logRepo);
  const personaRepo: PersonaRepo = new PersonaRepoImpl(settingsRepo);
  const authService: AuthService = new Auth(settingsRepo, config.appSecret, clock.now, passwordRounds);
  const tuningService: TuningService = new TuningService(settingsRepo, config, onTuningChange, clock.now);
  return {
    settingsRepo,
    personaRepo,
    authService,
    tuningService,
    logService,
    socialOAuthService: new SocialOAuth(settingsRepo, config),
  };
}
