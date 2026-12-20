import type { JsonObject } from "@/modules/shared/domain/valueobject/json-value";
import type { WatermarkClassificationMatch } from "./model/watermark-classification-match";
import type { ScriptCheckResult } from "./model/script-check-result";
import { spawn, type ChildProcess } from "node:child_process";
import { existsSync } from "node:fs";
import { createInterface } from "node:readline";
import { sanitizeLogLine, whichBin } from "./bin";
import { parseCustomWatermarkStep, watermarkScriptVersions } from "@/modules/watermark/domain/custom-scripts";
import {
  DEFAULT_REPO_ROOT,
  getCustomWatermarkScript,
  listCustomWatermarkScripts,
  resolveScriptAbsolutePath,
} from "./custom-scripts-node";

function scriptEnv(workDir: string): NodeJS.ProcessEnv {
  const ffmpeg: string | null = process.env.FFMPEG_PATH || whichBin("ffmpeg");
  const ffprobe: string | null = process.env.FFPROBE_PATH || whichBin("ffprobe");
  return {
    ...process.env,
    TMPDIR: workDir,
    TMP: workDir,
    TEMP: workDir,
    ...(ffmpeg ? { FFMPEG_PATH: ffmpeg } : {}),
    ...(ffprobe ? { FFPROBE_PATH: ffprobe } : {}),
  };
}

function stopScript(child: ChildProcess) {
  if (!child.pid || child.exitCode !== null || child.signalCode !== null) return;
  if (process.platform === "win32") {
    const stop: ChildProcess = spawn("taskkill.exe", ["/pid", String(child.pid), "/t", "/f"], {
      stdio: "ignore",
      windowsHide: true,
    });
    stop.on("error", () => child.kill());
    stop.on("exit", (code) => {
      if (code !== 0) child.kill();
    });
  } else {
    try {
      process.kill(-child.pid, "SIGKILL");
    } catch {
      child.kill();
    }
  }
}

/** Runs a single static watermark script in --check-only --json mode. */
export async function checkCustomWatermarkScript(options: {
  scriptPath: string;
  inputPath: string;
  workDir: string;
  signal?: AbortSignal;
  timeoutMs?: number;
}): Promise<ScriptCheckResult> {
  options.signal?.throwIfAborted();
  if (!existsSync(options.scriptPath)) {
    return { code: 1, status: "error", message: `Script file not found: ${options.scriptPath}` };
  }

  const child: import("node:child_process").ChildProcessByStdio<
    null,
    import("node:stream").Readable,
    import("node:stream").Readable
  > = spawn(process.execPath, [options.scriptPath, options.inputPath, "--check-only", "--json"], {
    detached: process.platform !== "win32",
    windowsHide: true,
    stdio: ["ignore", "pipe", "pipe"],
    env: scriptEnv(options.workDir),
  });

  let timedOut: boolean = false;
  const timeout: NodeJS.Timeout = setTimeout(() => {
    timedOut = true;
    stopScript(child);
  }, options.timeoutMs ?? 30_000);

  const abort: () => void = () => stopScript(child);
  options.signal?.addEventListener("abort", abort, { once: true });

  let stdout: string = "";
  let stderr: string = "";
  child.stdout.setEncoding("utf8").on("data", (chunk: string) => {
    stdout += chunk;
  });
  child.stderr.setEncoding("utf8").on("data", (chunk: string) => {
    stderr += chunk;
  });

  try {
    const code: number | null = await new Promise<number | null>((done, fail) => {
      const onAbort: () => void = () => {
        stopScript(child);
        fail(options.signal?.reason instanceof Error ? options.signal.reason : new Error("Operation cancelled."));
      };
      if (options.signal) {
        if (options.signal.aborted) {
          onAbort();
          return;
        }
        options.signal.addEventListener("abort", onAbort, { once: true });
      }
      const cleanup: () => void = () => {
        options.signal?.removeEventListener("abort", onAbort);
      };
      child.once("error", (err) => {
        cleanup();
        fail(err);
      });
      child.once("close", (c) => {
        cleanup();
        done(c);
      });
    });
    options.signal?.throwIfAborted();
    if (timedOut) {
      return { code, status: "error", message: "Script check timed out." };
    }
    let parsed: { status?: string; message?: string; details?: JsonObject } = {};
    try {
      parsed = JSON.parse(stdout) ?? {};
    } catch {}
    const status: string =
      typeof parsed.status === "string" ? parsed.status : code === 0 ? "matched" : code === 2 ? "skipped" : "error";
    const message: string =
      typeof parsed.message === "string"
        ? sanitizeLogLine(parsed.message)
        : sanitizeLogLine(stderr.trim()).slice(0, 240);
    return { code, status, message, ...(parsed.details ? { details: parsed.details } : {}) };
  } finally {
    clearTimeout(timeout);
    options.signal?.removeEventListener("abort", abort);
  }
}

/**
 * Classifies a media file against all registered static watermark scripts (--check-only --json).
 * Returns the first matching static script, or null if none match.
 */
export async function classifyWatermarkWithScripts(options: {
  inputPath: string;
  workDir: string;
  signal: AbortSignal;
  repoRoot?: string;
  mediaSize?: { width: number | null; height: number | null };
  onLog?: (message: string) => void;
}): Promise<WatermarkClassificationMatch | null> {
  if (
    options.mediaSize?.width &&
    options.mediaSize?.height &&
    (options.mediaSize.width < 32 || options.mediaSize.height < 32)
  ) {
    options.onLog?.(
      `Static watermark check skipped (${options.mediaSize.width}x${options.mediaSize.height} is below minimum size).`,
    );
    return null;
  }
  const repoRoot: string = options.repoRoot ?? DEFAULT_REPO_ROOT;
  const scripts: {
    version: number;
    scriptFile: string;
    id: string;
    name: string;
    source?: "builtin" | "exported";
    versions?: readonly import("@/modules/watermark/domain/valueobject/watermark-script-version").WatermarkScriptVersion[];
    description?: string;
    createdAt?: string | null;
    updatedAt?: string | null;
    logCollapses: readonly import("@/modules/watermark/domain/custom-scripts").CustomWatermarkLogStep[];
  }[] = listCustomWatermarkScripts(repoRoot).flatMap((script) =>
    watermarkScriptVersions(script).map((version) => ({ ...script, ...version })),
  );
  for (const script of scripts) {
    options.signal.throwIfAborted();
    const scriptPath: string | null = resolveScriptAbsolutePath(script.scriptFile, repoRoot);
    if (!scriptPath || !existsSync(scriptPath)) {
      options.onLog?.(`Static check skipped (${script.name}): script file not found (${script.scriptFile}).`);
      continue;
    }
    options.onLog?.(`Checking static watermark script ${script.id} (${script.name} v${script.version})…`);
    try {
      const res: ScriptCheckResult = await checkCustomWatermarkScript({
        scriptPath,
        inputPath: options.inputPath,
        workDir: options.workDir,
        signal: options.signal,
      });
      if (res.code === 0 && res.status === "matched") {
        options.onLog?.(`Matched static script ${script.id} (${script.name}): ${res.message || "watermark detected"}`);
        return {
          script,
          message: res.message || `Matched static watermark script: ${script.name}.`,
          ...(res.details ? { details: res.details } : {}),
        };
      }
      options.onLog?.(`No match for ${script.name}${res.message ? ` (${res.message})` : ""}.`);
    } catch (err) {
      if (options.signal.aborted) throw err;
      const msg: string = err instanceof Error ? err.message : String(err);
      options.onLog?.(`Static check warning (${script.name}): ${sanitizeLogLine(msg)}`);
    }
  }
  return null;
}

export async function runCustomWatermarkScript(options: {
  scriptId: string;
  scriptVersion?: number;
  inputPath: string;
  outputPath: string;
  workDir: string;
  signal: AbortSignal;
  repoRoot?: string;
  onStep: (id: string, message: string) => void;
  onLog: (message: string) => void;
}): Promise<void> {
  const repoRoot: string = options.repoRoot ?? DEFAULT_REPO_ROOT;
  const script: import("@/modules/watermark/domain/custom-scripts").CustomWatermarkScript | undefined =
    getCustomWatermarkScript(options.scriptId, repoRoot, options.scriptVersion);
  if (!script) throw new Error("Unsupported watermark type or version.");
  const scriptPath: string | null = resolveScriptAbsolutePath(script.scriptFile, repoRoot);
  if (!scriptPath || !existsSync(scriptPath)) throw new Error(`${script.name} watermark script is missing.`);
  options.signal.throwIfAborted();

  const child: import("node:child_process").ChildProcessByStdio<
    null,
    import("node:stream").Readable,
    import("node:stream").Readable
  > = spawn(
    process.execPath,
    [scriptPath, options.inputPath, options.outputPath, "--overwrite", "--json", "--progress"],
    {
      detached: process.platform !== "win32",
      windowsHide: true,
      stdio: ["ignore", "pipe", "pipe"],
      env: scriptEnv(options.workDir),
    },
  );
  const abort: () => void = () => stopScript(child);
  options.signal.addEventListener("abort", abort, { once: true });
  let output: string = "";
  child.stdout.setEncoding("utf8").on("data", (chunk: string) => {
    output += chunk;
  });
  const activity: import("node:readline").Interface = createInterface({ input: child.stderr });
  activity.on("line", (raw) => {
    const event: { id: string; message: string } | null = parseCustomWatermarkStep(raw);
    if (event && script.logCollapses.some((step) => step.id === event.id))
      options.onStep(event.id, sanitizeLogLine(event.message));
    else options.onLog(sanitizeLogLine(raw));
  });
  try {
    const code: number | null = await new Promise<number | null>((done, fail) => {
      child.once("error", fail);
      child.once("close", done);
    });
    options.signal.throwIfAborted();
    let result: { status?: string; message?: string } = {};
    try {
      result = JSON.parse(output) ?? {};
    } catch {}
    const message: string = typeof result.message === "string" ? sanitizeLogLine(result.message) : "";
    if (code !== 0 || result.status !== "cleaned")
      throw new Error(message || `${script.name} watermark script failed (exit ${code ?? "unknown"}).`);
  } finally {
    options.signal.removeEventListener("abort", abort);
    activity.close();
  }
}
