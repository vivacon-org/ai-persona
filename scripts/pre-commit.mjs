import { execFileSync, spawnSync } from "node:child_process";
import { resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");

const names = (args) =>
  execFileSync("git", ["-c", "core.safecrlf=false", "diff", "--name-only", "--no-renames", "-z", ...args], {
    cwd: root,
    encoding: "utf8",
  })
    .split("\0")
    .filter(Boolean);

const staged = names(["--cached"]);
if (!staged.length) process.exit(0);

const unstaged = new Set(names([]));
const partial = staged.filter(
  (path) => /^(?:client|server|flow-bridge|scripts|\.github\/workflows)\//.test(path) && unstaged.has(path),
);
if (partial.length) {
  console.error(`Pre-commit checks require a matching staged and working copy for:\n${partial.join("\n")}`);
  process.exit(1);
}

const hasClient = staged.some((path) => path.startsWith("client/"));
const hasServer = staged.some((path) => path.startsWith("server/"));

const hasFlowBridge = staged.some((path) => path.startsWith("flow-bridge/"));

if (!hasClient && !hasServer && !hasFlowBridge) process.exit(0);

const npmCmd = process.platform === "win32" ? "npm.cmd" : "npm";
const run = (cwd, args) => {
  const result = spawnSync(npmCmd, args, { cwd, stdio: "inherit", shell: process.platform === "win32" });
  if (result.error) console.error(result.error.message);
  if ((result.status ?? 1) !== 0) process.exit(result.status ?? 1);
};

// Fast pre-commit gate: lint, format, and typecheck for staged apps only.
// Full unit/integration/watermark/worker suites run via `npm run check` and CI.
console.log("Running fast pre-commit checks (lint, format, typecheck).");
if (hasClient) {
  run(resolve(root, "client"), ["run", "lint"]);
  run(resolve(root, "client"), ["run", "format:check"]);
  run(resolve(root, "client"), ["run", "typecheck"]);
}
if (hasServer) {
  run(resolve(root, "server"), ["run", "lint"]);
  run(resolve(root, "server"), ["run", "format:check"]);
  run(resolve(root, "server"), ["run", "typecheck"]);
}
if (hasFlowBridge) {
  run(resolve(root, "flow-bridge"), ["run", "format:check"]);
  run(resolve(root, "flow-bridge"), ["run", "typecheck"]);
}
