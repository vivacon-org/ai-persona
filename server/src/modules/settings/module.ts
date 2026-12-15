import type { Clock } from "../shared/domain/port/clock";
import type { SettingsRepo } from "../shared/domain/port/settings-repo";
import type { Config } from "../shared/domain/valueobject/config";
import type { Database } from "../shared/infra/persistence/model/database";
import type { AuthService } from "./domain/port/auth-service";
import type { LogRepo } from "./domain/port/log-repo";
import type { PersonaRepo } from "./domain/port/persona-repo";
import { LogService } from "./domain/service/logs";
import { TuningService } from "./domain/service/tuning";
import { PersonaRepoImpl } from "./infra/persistence/persona-repo-impl";
import { SqliteLogRepo } from "./infra/persistence/sqlite-log-repo";
import { SqliteSettingsRepo } from "./infra/persistence/sqlite-settings-repo";
import { Auth } from "./infra/security/auth";

export type SettingsModule = {
  settingsRepo: SettingsRepo;
  personaRepo: PersonaRepo;
  authService: AuthService;
  tuningService: TuningService;
  logService: LogService;
};

/** Wires settings, persona, auth, tuning, and app logs. */
export function buildSettingsModule(
  database: Database,
  config: Config,
  clock: Clock,
  passwordRounds: number,
  onTuningChange: () => void,
): SettingsModule {
  const settingsRepo: SettingsRepo = new SqliteSettingsRepo(database);
  const logRepo: LogRepo = new SqliteLogRepo(database);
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
  };
}
