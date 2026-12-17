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
  (path) => /^(?:client|server|scripts|\.github\/workflows)\//.test(path) && unstaged.has(path),
);
if (partial.length) {
  console.error(`Pre-commit checks require a matching staged and working copy for:\n${partial.join("\n")}`);
  process.exit(1);
}

console.log("Running the local CI checks before committing.");
const result = spawnSync(process.execPath, ["scripts/cf-check.mjs"], { cwd: root, stdio: "inherit" });
if (result.error) console.error(result.error.message);
process.exitCode = result.status ?? 1;
