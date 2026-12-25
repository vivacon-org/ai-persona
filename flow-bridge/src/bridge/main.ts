import { resolve } from "node:path";
import { serve } from "@hono/node-server";
import { bridgeApp } from "./app.ts";
import { JobQueue } from "./job-queue.ts";
import { KeyStore } from "./key-store.ts";
import { FolderOutputStore } from "./output-store.ts";

const dataDir = resolve(import.meta.dirname, "../../data");
const port = Number(process.env.FLOW_BRIDGE_PORT) || 8790;
// Only this computer can reach it, unless the owner opens it on purpose.
const hostname = process.env.FLOW_BRIDGE_HOST || "127.0.0.1";
const dailyLimit = Number(process.env.FLOW_BRIDGE_DAILY_LIMIT) || 30;

const outputs = new FolderOutputStore(resolve(dataDir, "outputs"));
await outputs.clear();
const keys = new KeyStore(resolve(dataDir, "keys.json"));
serve({ fetch: bridgeApp({ queue: new JobQueue(outputs, { dailyLimit }), keys }).fetch, port, hostname }, () => {
  console.log(`Flow bridge: http://${hostname}:${port}, at most ${dailyLimit} jobs a day`);
  if (!keys.list().length) console.log("No keys yet: npm run key -- extension, then npm run key -- add ai-persona");
});
