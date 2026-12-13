import { spawnSync } from "node:child_process";
import { resolve } from "node:path";

// Cross-platform pre-deploy check:
// 1. TypeScript check + unit tests for standalone client/
// 2. TypeScript check + unit tests + Miniflare (workerd) Worker tests for standalone server/
const root = resolve(import.meta.dirname, "..");
const env = { ...process.env, FEATURE_WATERMARK_GENERAL_TAB: "false", WRANGLER_SEND_METRICS: "false" };
const isWin = process.platform === "win32";

function run(cwd, args) {
  const res = isWin
    ? spawnSync("cmd.exe", ["/c", "npm.cmd", ...args], { cwd, stdio: "inherit", env })
    : spawnSync("npm", args, { cwd, stdio: "inherit", env });
  if (res.status !== 0) process.exit(res.status ?? 1);
}

run(resolve(root, "client"), ["run", "typecheck"]);
run(resolve(root, "client"), ["test"]);
run(resolve(root, "server"), ["run", "typecheck"]);
run(resolve(root, "server"), ["test"]);
run(resolve(root, "server"), ["run", "test:worker"]);
