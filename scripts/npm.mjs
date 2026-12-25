import { spawn, spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { packExtension } from "./extension.mjs";

// Shared helpers for the root commands (package.json at the repo root).
export const root = resolve(import.meta.dirname, "..");
export const clientDir = resolve(root, "client");
export const serverDir = resolve(root, "server");
const isWin = process.platform === "win32";

/** Runs npm in a folder and exits this process if it fails. */
export function npm(cwd, args) {
  const res = isWin
    ? spawnSync("cmd.exe", ["/c", "npm.cmd", ...args], { cwd, stdio: "inherit" })
    : spawnSync("npm", args, { cwd, stdio: "inherit" });
  if (res.status !== 0) process.exit(res.status ?? 1);
}

/** Installs client/ and server/ dependencies the first time (`npm run setup` reinstalls them). */
export function ensureInstalled() {
  for (const dir of [clientDir, serverDir]) if (!existsSync(resolve(dir, "node_modules"))) npm(dir, ["install"]);
}

/** Starts a Node script (a package's own bin file) without a shell, so Ctrl+C stops it on every OS. */
export function node(cwd, script, args, env = {}) {
  return spawn(process.execPath, [resolve(cwd, script), ...args], { cwd, stdio: "inherit", env: { ...process.env, ...env } });
}

/** Builds client/dist, with the Chrome extension to download. CF_BUILD=1 hides the Watermark tab (Cloudflare has no FFmpeg). */
export function buildClient({ cloudflare = false } = {}) {
  packExtension();
  const res = spawnSync(process.execPath, [resolve(clientDir, "node_modules/vite/bin/vite.js"), "build", "--config", "vite.config.ts"], {
    cwd: clientDir,
    stdio: "inherit",
    env: { ...process.env, ...(cloudflare ? { CF_BUILD: "1" } : {}) },
  });
  if (res.status !== 0) process.exit(res.status ?? 1);
}

/** Keeps the children running until one stops or the user presses Ctrl+C, then stops the rest. */
export function supervise(children) {
  let exiting = false;
  const stopAll = (code) => {
    if (exiting) return;
    exiting = true;
    for (const child of children) if (child.exitCode === null) child.kill("SIGTERM");
    process.exitCode = code;
  };
  for (const child of children) child.on("exit", (code) => stopAll(code ?? 0));
  for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, () => stopAll(0));
}
