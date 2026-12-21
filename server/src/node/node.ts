import type { Hono } from "hono";
import { join } from "node:path";
import type { ServerType } from "@hono/node-server";
import { makeApp } from "@/app/app";
import { makeContainer, type Container } from "@/app/container";
import { loadConfig, readEnvValues } from "@/modules/shared/infra/config/config-node";
import type { Log } from "@/modules/shared/domain/port/logger";
import { LocalMediaStore } from "@/modules/shared/infra/storage/local-media-store";
import { BackgroundJobs } from "./background-jobs";
import { mountClientAssets } from "./client-assets";
import { installShutdownHandlers } from "./graceful-shutdown";
import { startHttpServer } from "./http-server";
import { scheduleLocalJobs } from "./local-job-schedule";
import { bootstrapMasterAccount } from "./master-account-bootstrap";
import { mountPublicMedia } from "./public-media-route";
import { loadTlsConfig, type TlsOptions } from "./tls";
import { TrendFetchRunner } from "./trend-fetch-runner";

// Local server: API + built web client, bound to this Mac only.
// Background jobs: fetch due sources (accounts hourly, hashtags every 3 h by default), publish scheduled posts every minute.
// .env is read once: Config gets its part, and WEB_HOST, INIT_ACCOUNT_* and TLS settings are read from the same values.
const envValues: Record<string, string> = readEnvValues();
const container: Container = await makeContainer(loadConfig(process.env, envValues));
const log: Log = container.log; // console + ~/ai-persona/logs/app-<day>.log + database (Settings → Logs)
const trendFetchRunner: TrendFetchRunner = new TrendFetchRunner(container.trendFetchService, log);
const jobs: BackgroundJobs = new BackgroundJobs(log);

// The button starts the fetch and returns at once; the page follows /api/trends/progress.
const app: Hono = makeApp(container, {
  onFetch: async (ids) => {
    trendFetchRunner.fetch(ids).catch((error: Error) => log.error(`Fetch failed: ${error.message}`));
    return { started: true };
  },
  fetchProgress: () => trendFetchRunner.progress(),
});
mountPublicMedia(
  app,
  new LocalMediaStore(join(container.config.dataDir, "media"), container.config.publicMediaBaseUrl),
);
mountClientAssets(app);

await bootstrapMasterAccount(container.authService, envValues, log);

const host: string = envValues.WEB_HOST?.trim() || "127.0.0.1";
const tls: TlsOptions | null = await loadTlsConfig(container.config.dataDir, log, envValues);
const server: ServerType = startHttpServer(app, container.config.port, host, tls, log);

// LOCAL_JOBS=off in .env: this server only answers the page (and its buttons). Use it when Cloudflare is the live copy,
// so the two never both publish a scheduled post, fetch trends or spend Meta/Gemini quota on their own.
if (!container.config.localJobs)
  log.warn("Background jobs are OFF (LOCAL_JOBS=off): no auto-fetch, no scheduled publishing, no insights or cleanup");
else scheduleLocalJobs(container, jobs, trendFetchRunner);

installShutdownHandlers({
  server,
  log,
  stopJobs: () => jobs.stop(),
  pending: () => {
    const fetching: Promise<void> | undefined = trendFetchRunner.current()?.then(
      () => undefined,
      () => undefined,
    );
    return fetching ? [jobs.idle(), fetching] : [jobs.idle()];
  },
  exit: (code) => process.exit(code),
});
