import { spawnSync } from "node:child_process";
import { resolve } from "node:path";

// Cross-platform Cloudflare/CI client build with FEATURE_WATERMARK_REMOVAL=false
// so src/watermark/ is completely excluded from dist/.
const viteBin = resolve(import.meta.dirname, "../node_modules/vite/bin/vite.js");
const res = spawnSync(process.execPath, [viteBin, "build"], {
  stdio: "inherit",
  env: { ...process.env, FEATURE_WATERMARK_REMOVAL: "false" },
});
process.exit(res.status ?? 1);
