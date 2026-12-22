import type { CallLogRepo } from "./domain/port/call-log-repo";
import type { Clock } from "./domain/port/clock";
import type { Log } from "./domain/port/logger";
import type { MediaStore } from "./domain/port/media-store";
import type { Config } from "./domain/valueobject/config";
import type { YoutubeClient } from "./infra/client/model/youtube-client";
import type { TiktokClient } from "./infra/client/model/tiktok-client";
import { ModelCatalog } from "./infra/client/model-catalog";
import type { GeminiClient } from "./infra/client/model/gemini-client";
import type { MetaClient } from "./infra/client/model/meta-client";
import type { ModelList } from "./infra/client/model/model-list";
import type { QuotaLimiter } from "./infra/client/model/quota-limiter";
import { RateLimiter } from "./infra/client/rate-limiter";
import { AppLogger } from "./infra/logging/app-logger";
import { DbSink } from "./infra/logging/db-sink";
import type { LogEntry } from "./infra/logging/model/log-entry";
import type { LogSink } from "./infra/logging/model/log-sink";
import { CallLogRepoImpl } from "./infra/persistence/call-log-repo-impl.ts";
import type { Database } from "./infra/persistence/model/database";

/** The third-party clients the core uses; each comes from the plugin that provides it (app/integrations.ts). */
export type SharedClients = {
  youtubeClient: YoutubeClient;
  tiktokClient: TiktokClient;
  metaClient: MetaClient;
  geminiClient: GeminiClient;
};

export type SharedModule = SharedClients & {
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
  clients: SharedClients;
};

/** One tenant's AI rate limiter: each tenant has its own key and quota, counted in its own call log. */
export function tenantQuotaLimiter(database: Database, tenantId: string, config: Config): QuotaLimiter {
  const callLogRepo: CallLogRepo = new CallLogRepoImpl(database, tenantId);
  return new RateLimiter(callLogRepo, config.gemini.limits);
}

/** Wires shared infrastructure (logging, model catalog) around the plugins' clients. */
export function buildSharedModule({
  database,
  mediaStore,
  logSinks,
  logSinkRepo,
  quotaLimiter,
  clients,
}: SharedModuleDeps): SharedModule {
  const clock: Clock = { now: () => Date.now() };
  const log: Log = new AppLogger([...logSinks, new DbSink(logSinkRepo)], clock.now);
  const modelList: ModelList = new ModelCatalog(clients.geminiClient, clock.now);
  return { ...clients, database, mediaStore, clock, log, quotaLimiter, modelList };
}
