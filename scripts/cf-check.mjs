import { spawnSync } from "node:child_process";
import { resolve } from "node:path";

// Run lint, formatting, type checks, and tests for both apps, then the local Worker suite.
const root = resolve(import.meta.dirname, "..");
const env = { ...process.env, FEATURE_WATERMARK_GENERAL_TAB: "false", WRANGLER_SEND_METRICS: "false" };
const isWin = process.platform === "win32";

function run(cwd, args) {
  const res = isWin
    ? spawnSync("cmd.exe", ["/c", "npm.cmd", ...args], { cwd, stdio: "inherit", env })
    : spawnSync("npm", args, { cwd, stdio: "inherit", env });
  if (res.status !== 0) process.exit(res.status ?? 1);
}

for (const app of ["client", "server"]) {
  run(resolve(root, app), ["run", "lint"]);
  run(resolve(root, app), ["run", "format:check"]);
}
run(resolve(root, "client"), ["run", "typecheck"]);
run(resolve(root, "client"), ["test"]);
run(resolve(root, "server"), ["run", "typecheck"]);
run(resolve(root, "server"), ["test"]);
run(resolve(root, "server"), ["run", "test:worker"]);
