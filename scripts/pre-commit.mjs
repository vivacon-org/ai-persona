import { execFileSync, spawnSync } from "node:child_process";
import { resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
const CODE_FILE = /\.(?:[cm]?[jt]sx?|s?css|json|jsonc)$/;

const names = (args) =>
  execFileSync("git", ["-c", "core.safecrlf=false", "diff", "--name-only", "--no-renames", "-z", ...args], {
    cwd: root,
    encoding: "utf8",
  })
    .split("\0")
    .filter(Boolean);

const staged = names(["--cached"]);
const existingStaged = new Set(names(["--cached", "--diff-filter=ACMR"]));
const unstaged = new Set(names([]));
const partial = staged.filter((path) => /^(?:client|server)\//.test(path) && CODE_FILE.test(path) && unstaged.has(path));
if (partial.length) {
  console.error(`Pre-commit checks require a matching staged and working copy for:\n${partial.join("\n")}`);
  process.exit(1);
}

const windows = process.platform === "win32";
const run = (cwd, cmd, args) => {
  const result = spawnSync(windows ? "cmd.exe" : cmd, windows ? ["/d", "/c", cmd, ...args] : args, {
    cwd,
    stdio: "inherit",
  });
  if (result.error) console.error(result.error.message);
  return result.status === 0;
};

let ranAny = false;
let failed = false;

for (const app of ["client", "server"]) {
  const files = staged
    .filter((path) => path.startsWith(`${app}/`) && CODE_FILE.test(path))
    .map((path) => path.slice(app.length + 1));
  if (!files.length) continue;

  const formatFiles = files.filter((file) => existingStaged.has(`${app}/${file}`));
  ranAny = true;
  const cwd = resolve(root, app);
  const npm = windows ? "npm.cmd" : "npm";
  const npx = windows ? "npx.cmd" : "npx";
  console.log(`Checking ${app} (${files.length} staged code file${files.length === 1 ? "" : "s"})`);

  if (
    !run(cwd, npm, ["run", "lint"]) ||
    (formatFiles.length && !run(cwd, npx, ["prettier", "--check", ...formatFiles])) ||
    !run(cwd, npm, ["run", "typecheck"]) ||
    !run(cwd, npm, ["test"])
  ) {
    failed = true;
  }
}

if (!ranAny) console.log("No client/server code changes staged; skipping checks.");
if (failed) process.exitCode = 1;
