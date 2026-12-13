import { spawnSync } from "node:child_process";
import { resolve } from "node:path";

// Cloudflare uses the same client as the local server. Runtime status controls watermark availability.
const viteBin = resolve(import.meta.dirname, "../node_modules/vite/bin/vite.js");
const res = spawnSync(process.execPath, [viteBin, "build", "--config", "client/vite.config.ts"], {
  stdio: "inherit",
  env: { ...process.env, CF_BUILD: "1" },
});
process.exit(res.status ?? 1);
