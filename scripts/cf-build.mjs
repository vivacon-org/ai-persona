import { spawnSync } from "node:child_process";
import { resolve } from "node:path";

// Cloudflare uses the same client as the local server. Runtime status controls watermark availability.
const clientDir = resolve(import.meta.dirname, "../client");
const viteBin = resolve(clientDir, "node_modules/vite/bin/vite.js");
const res = spawnSync(process.execPath, [viteBin, "build", "--config", "vite.config.ts"], {
  cwd: clientDir,
  stdio: "inherit",
  env: { ...process.env, CF_BUILD: "1" },
});
process.exit(res.status ?? 1);
