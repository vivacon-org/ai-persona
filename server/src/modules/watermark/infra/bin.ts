import {
  spawn,
  spawnSync,
  type ChildProcess,
  type SpawnOptions,
  type SpawnSyncOptionsWithStringEncoding,
} from "node:child_process";
import { existsSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import ffmpegStatic from "ffmpeg-static";

const CREDENTIAL_RE: RegExp =
  /(\bbearer\s+)([^\s",;]+)|(\b(?:api[_ -]?key|access[_ -]?token|refresh[_ -]?token|password)\b["\s]*[:=]["\s]*)([^\s",;]+)/gi;
const PROVIDER_KEY_RE: RegExp = /\b(?:sk-[a-zA-Z0-9_-]{20,}|AIza[a-zA-Z0-9_-]{30,})\b/g;
const ANSI_RE: RegExp = /\x1b\[[0-?]*[ -/]*[@-~]/g;
const WIN_EXEC_EXT: RegExp = /\.(?:exe|cmd|bat|com)$/i;

const binCache: Map<string, string | null> = new Map<string, string | null>();

export function safeRm(path: string): void {
  try {
    rmSync(path, { recursive: true, force: true, maxRetries: 6, retryDelay: 150 });
  } catch {
    // Ignore transient Windows directory handle locks during temp cleanup
  }
}

export function sanitizeLogLine(line: string): string {
  return line
    .replace(/\r?\n$/, "")
    .replace(ANSI_RE, "")
    .replace(
      CREDENTIAL_RE,
      (_match, bearerPrefix, _value, keyPrefix) => (bearerPrefix || keyPrefix || "") + "[redacted]",
    )
    .replace(PROVIDER_KEY_RE, "[redacted]");
}

export function spawnBin(executable: string, args: string[], options: SpawnOptions): ChildProcess {
  return spawn(executable, args, { ...options, shell: false });
}

/** Synchronous version of spawnBin for short CLI probes/commands. */
export function spawnBinSync(executable: string, args: string[], options: SpawnSyncOptionsWithStringEncoding) {
  return spawnSync(executable, args, { ...options, shell: false });
}

export function isExecutablePath(path: string): boolean {
  return (process.platform !== "win32" || WIN_EXEC_EXT.test(path)) && existsSync(path);
}

function findBundledFfprobe(): string | null {
  try {
    const require: NodeRequire = createRequire(import.meta.url);
    const mod: { path?: string } = require("ffprobe-static") as { path?: string };
    return mod.path && isExecutablePath(mod.path) ? mod.path : null;
  } catch {
    return null;
  }
}

export function whichBin(name: string): string | null {
  if (name === "ffmpeg" && process.env.FFMPEG_PATH && isExecutablePath(process.env.FFMPEG_PATH)) {
    return process.env.FFMPEG_PATH;
  }
  if (name === "ffprobe" && process.env.FFPROBE_PATH && isExecutablePath(process.env.FFPROBE_PATH)) {
    return process.env.FFPROBE_PATH;
  }
  if (binCache.has(name)) return binCache.get(name) ?? null;

  let resolved: string | null = null;
  if (name === "ffmpeg" && typeof ffmpegStatic === "string" && isExecutablePath(ffmpegStatic)) {
    resolved = ffmpegStatic;
  } else if (name === "ffprobe") {
    resolved = findBundledFfprobe();
  }

  if (!resolved) {
    const cmd: "which" | "where" = process.platform === "win32" ? "where" : "which";
    const result: import("node:child_process").SpawnSyncReturns<string> = spawnSync(cmd, [name], {
      encoding: "utf8",
      windowsHide: true,
    });
    if (result.status === 0 && result.stdout) {
      resolved =
        result.stdout
          .split(/\r?\n/)
          .map((line) => line.trim())
          .find((candidate) => candidate && isExecutablePath(candidate)) ?? null;
    }
  }

  binCache.set(name, resolved);
  return resolved;
}

export function findAgyExecutable(): string | null {
  if (process.env.ANTIGRAVITY_CLI && isExecutablePath(process.env.ANTIGRAVITY_CLI)) return process.env.ANTIGRAVITY_CLI;
  return whichBin("agy");
}
