import { execFileSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
const hook = resolve(
  root,
  execFileSync("git", ["rev-parse", "--git-path", "hooks/pre-commit"], { cwd: root, encoding: "utf8" }).trim(),
);
const marker = "# ai-persona pre-commit";
const previous = existsSync(hook) ? readFileSync(hook, "utf8") : "";
if (previous && !previous.includes(marker)) {
  console.error(`An existing hook is installed at ${hook}. Add 'node scripts/pre-commit.mjs' to it.`);
  process.exit(1);
}

mkdirSync(dirname(hook), { recursive: true });
writeFileSync(hook, `#!/bin/sh\n${marker}\nset -eu\ncd "$(git rev-parse --show-toplevel)"\nexec node scripts/pre-commit.mjs\n`);
chmodSync(hook, 0o755);
console.log(`Installed pre-commit hook at ${hook}`);
