import type { CallLogRepo } from "./domain/port/call-log-repo";
import type { Clock } from "./domain/port/clock";
import type { Log } from "./domain/port/logger";
import type { MediaStore } from "./domain/port/media-store";
import type { SettingsRepo } from "./domain/port/settings-repo";
import type { Config } from "./domain/valueobject/config";
import { GeminiClientImpl } from "./infra/client/gemini-client-impl";
import { YoutubeClientImpl } from "./infra/client/youtube-client-impl";
import type { YoutubeClient } from "./infra/client/model/youtube-client";
import type { YoutubeLinkedAccess } from "./infra/client/model/youtube-linked-access";
import { TiktokClientImpl } from "./infra/client/tiktok-client-impl";
import type { TiktokClient } from "./infra/client/model/tiktok-client";
import type { TiktokTokenSource } from "./infra/client/model/tiktok-token-source";
import { MetaClientImpl } from "./infra/client/meta-client-impl";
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

export type SharedModule = {
  database: Database;
  mediaStore: MediaStore;
  clock: Clock;
  log: Log;
  youtubeClient: YoutubeClient;
  tiktokClient: TiktokClient;
  metaClient: MetaClient;
  geminiClient: GeminiClient;
  quotaLimiter: QuotaLimiter;
  modelList: ModelList;
};

/** What the shared module needs from the runtime and the settings module. */
export type SharedModuleDeps = {
  config: Config;
  database: Database;
  /** The tenant whose AI calls are counted (each tenant has its own Gemini key and quota). */
  tenantId: string;
  mediaStore: MediaStore;
  /** Runtime log sinks (console, file); a database sink on `logSinkRepo` is added after them. */
  logSinks: LogSink[];
  settingsRepo: SettingsRepo;
  logSinkRepo: { add(entry: LogEntry): Promise<void> };
  /** The tenant's YouTube channel linked through OAuth, used when it has no YouTube credentials of its own. */
  youtubeLink?: YoutubeLinkedAccess;
  /** The tenant's TikTok account linked through OAuth (falls back to its pasted access token). */
  tiktokTokenSource?: TiktokTokenSource;
};

/** Wires shared infrastructure (logging, HTTP clients, rate limiter, model catalog). */
export function buildSharedModule({
  config,
  database,
  tenantId,
  mediaStore,
  logSinks,
  settingsRepo,
  logSinkRepo,
  youtubeLink,
  tiktokTokenSource,
}: SharedModuleDeps): SharedModule {
  const clock: Clock = { now: () => Date.now() };
  const log: Log = new AppLogger([...logSinks, new DbSink(logSinkRepo)], clock.now);
  const callLogRepo: CallLogRepo = new CallLogRepoImpl(database, tenantId);
  // The Meta usage reading is shared through the database, so every copy of the app pauses at 90%.
  const metaClient: MetaClient = new MetaClientImpl(
    config.meta.token,
    config.meta.igUserId,
    config.meta.version,
    undefined,
    clock.now,
    {
      load: async () => JSON.parse((await settingsRepo.get("state.metaUsage")) ?? "null"),
      save: (value) => settingsRepo.set("state.metaUsage", JSON.stringify(value)),
    },
  );
  const quotaLimiter: QuotaLimiter = new RateLimiter(callLogRepo, config.gemini.limits);
  const geminiClient: GeminiClient = new GeminiClientImpl(
    config.gemini.apiKey,
    quotaLimiter,
    undefined,
    config.gemini.baseUrl,
    config.gemini.gatewayToken,
  );
  const modelList: ModelList = new ModelCatalog(geminiClient, clock.now);
  return {
    database,
    mediaStore,
    clock,
    log,
    youtubeClient: new YoutubeClientImpl(config.youtube, undefined, youtubeLink ?? null),
    tiktokClient: new TiktokClientImpl(tiktokTokenSource ?? config.tiktok.token),
    metaClient,
    geminiClient,
    quotaLimiter,
    modelList,
  };
}
