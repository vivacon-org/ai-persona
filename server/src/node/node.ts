import type { Hono } from "hono";
import { join } from "node:path";
import type { ServerType } from "@hono/node-server";
import { makeApp } from "@/app/app";
import { makePlatform, type Platform } from "@/app/container";
import { loadConfig, readEnvValues } from "@/modules/shared/infra/config/config-node";
import type { Log } from "@/modules/shared/domain/port/logger";
import { LocalMediaStore } from "@/modules/shared/infra/storage/local-media-store";
import { AutopilotRunner } from "./autopilot-runner";
import { BackgroundJobs } from "./background-jobs";
import { mountClientAssets } from "./client-assets";
import { installShutdownHandlers } from "./graceful-shutdown";
import { startHttpServer } from "./http-server";
import { scheduleLocalJobs } from "./local-job-schedule";
import { bootstrapMasterAccount } from "./master-account-bootstrap";
import { mountPublicMedia } from "./public-media-route";
import { PersonaFetchRunners } from "./persona-fetch-runners";
import { loadTlsConfig, type TlsOptions } from "./tls";

// Local server: API + built web client, bound to this Mac only.
// Background jobs: fetch due sources (accounts hourly, hashtags every 3 h by default), publish scheduled posts every minute.
// .env is read once: Config gets its part, and WEB_HOST, INIT_ACCOUNT_* and TLS settings are read from the same values.
const envValues: Record<string, string> = readEnvValues();
const platform: Platform = await makePlatform(loadConfig(process.env, envValues));
const log: Log = platform.log; // console + ~/ai-persona/logs/app-<day>.log + database (not shown to personas)
const runners: PersonaFetchRunners = new PersonaFetchRunners();
const jobs: BackgroundJobs = new BackgroundJobs(log);
const autopilot: AutopilotRunner = new AutopilotRunner();

// The button starts the fetch and returns at once; the page follows /api/trends/progress.
const app: Hono = makeApp(platform, {
  onFetch: async (container, ids) => {
    runners
      .for(container)
      .fetch(ids)
      .catch((error: Error) => container.log.error(`Fetch failed: ${error.message}`));
    return { started: true };
  },
  fetchProgress: (container) => runners.for(container).progress(),
  onAutopilot: async (container, runIds) => {
    void autopilot.start(container, runIds);
  },
});
mountPublicMedia(app, new LocalMediaStore(join(platform.config.dataDir, "media"), platform.config.publicMediaBaseUrl));
mountClientAssets(app);

await bootstrapMasterAccount(platform.accountService, envValues, log);

const host: string = envValues.WEB_HOST?.trim() || "127.0.0.1";
const tls: TlsOptions | null = await loadTlsConfig(platform.config.dataDir, log, envValues);
const server: ServerType = startHttpServer(app, platform.config.port, host, tls, log);

// LOCAL_JOBS=off in .env: this server only answers the page (and its buttons). Use it when Cloudflare is the live copy,
// so the two never both publish a scheduled post, fetch trends or spend Meta/Gemini quota on their own.
if (!platform.config.localJobs)
  log.warn(
    "Background jobs are OFF (LOCAL_JOBS=off): no auto-fetch, no scheduled publishing, no Autopilot, no insights or cleanup",
  );
else scheduleLocalJobs(platform, jobs, runners, autopilot);

installShutdownHandlers({
  server,
  log,
  stopJobs: () => jobs.stop(),
  pending: () => [
    jobs.idle(),
    ...autopilot.inFlight(),
    ...runners.inFlight().map((fetching) =>
      fetching.then(
        () => undefined,
        () => undefined,
      ),
    ),
  ],
  exit: (code) => process.exit(code),
});
