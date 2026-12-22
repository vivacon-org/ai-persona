import type { CallLogRepo } from "./domain/port/call-log-repo";
import type { Clock } from "./domain/port/clock";
import type { Log } from "./domain/port/logger";
import type { MediaStore } from "./domain/port/media-store";
import type { TextAi } from "./domain/port/text-ai";
import type { Config } from "./domain/valueobject/config";
import { ModelCatalog } from "./infra/client/model-catalog";
import type { ModelList } from "./infra/client/model/model-list";
import type { QuotaLimiter } from "./infra/client/model/quota-limiter";
import { RateLimiter } from "./infra/client/rate-limiter";
import { AppLogger } from "./infra/logging/app-logger";
import { DbSink } from "./infra/logging/db-sink";
import type { LogEntry } from "./infra/logging/model/log-entry";
import type { LogSink } from "./infra/logging/model/log-sink";
import { CallLogRepoImpl } from "./infra/persistence/call-log-repo-impl.ts";
import type { Database } from "./infra/persistence/model/database";

export type SharedModule = {
  database: Database;
  mediaStore: MediaStore;
  clock: Clock;
  log: Log;
  quotaLimiter: QuotaLimiter;
  modelList: ModelList;
};

/** What the shared module needs from the runtime, the settings module and the plugins. */
export type SharedModuleDeps = {
  database: Database;
  mediaStore: MediaStore;
  /** Runtime log sinks (console, file); a database sink on `logSinkRepo` is added after them. */
  logSinks: LogSink[];
  logSinkRepo: { add(entry: LogEntry): Promise<void> };
  quotaLimiter: QuotaLimiter;
  textAi: Pick<TextAi, "listModels">;
};

/** One persona's AI rate limiter: the quota belongs to the account's AI key, so calls of all its personas count. */
export function personaQuotaLimiter(database: Database, personaId: string, config: Config): QuotaLimiter {
  const callLogRepo: CallLogRepo = new CallLogRepoImpl(database, personaId);
  return new RateLimiter(callLogRepo, config.gemini.limits);
}

/** Wires shared infrastructure (logging, model catalog) for one persona. */
export function buildSharedModule({
  database,
  mediaStore,
  logSinks,
  logSinkRepo,
  quotaLimiter,
  textAi,
}: SharedModuleDeps): SharedModule {
  const clock: Clock = { now: () => Date.now() };
  const log: Log = new AppLogger([...logSinks, new DbSink(logSinkRepo)], clock.now);
  const modelList: ModelList = new ModelCatalog(textAi, clock.now);
  return { database, mediaStore, clock, log, quotaLimiter, modelList };
}
