import { execFileSync, spawnSync } from "node:child_process";
import { resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
const names = (args) =>
  execFileSync("git", ["-c", "core.safecrlf=false", "diff", "--name-only", "--no-renames", "-z", ...args], { cwd: root, encoding: "utf8" })
    .split("\0")
    .filter(Boolean);
const staged = names(["--cached"]);
const unstaged = new Set(names([]));
const partial = staged.filter((path) => /^(?:client|server)\//.test(path) && unstaged.has(path));
if (partial.length) {
  console.error(`Pre-commit checks require a matching staged and working copy for:\n${partial.join("\n")}`);
  process.exit(1);
}

const windows = process.platform === "win32";
let failed = false;
for (const app of ["client", "server"]) {
  console.log(`Checking ${app}`);
  const result = spawnSync(windows ? "cmd.exe" : "npm", windows ? ["/d", "/c", "npm.cmd", "run", "precommit"] : ["run", "precommit"], {
    cwd: resolve(root, app), stdio: "inherit",
  });
  if (result.error) console.error(result.error.message);
  if (result.status !== 0) failed = true;
}
if (failed) process.exitCode = 1;
