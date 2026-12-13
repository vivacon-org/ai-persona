import { spawn, type ChildProcess } from "node:child_process";
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { createInterface } from "node:readline";
import { sanitizeLogLine } from "./acp";
import { findCustomWatermarkScript, parseCustomWatermarkStep } from "../domain/custom-scripts";

function stopScript(child: ChildProcess) {
  if (!child.pid || child.exitCode !== null || child.signalCode !== null) return;
  if (process.platform === "win32") {
    const stop = spawn("taskkill.exe", ["/pid", String(child.pid), "/t", "/f"], { stdio: "ignore", windowsHide: true });
    stop.on("error", () => child.kill());
    stop.on("exit", (code) => { if (code !== 0) child.kill(); });
  } else {
    try { process.kill(-child.pid, "SIGKILL"); } catch { child.kill(); }
  }
}

export async function runCustomWatermarkScript(options: {
  scriptId: string;
  inputPath: string;
  outputPath: string;
  workDir: string;
  signal: AbortSignal;
  onStep: (id: string, message: string) => void;
  onLog: (message: string) => void;
}): Promise<void> {
  const script = findCustomWatermarkScript(options.scriptId);
  if (!script) throw new Error("Unsupported watermark type.");
  const scriptPath = resolve(import.meta.dirname, "../../../../..", script.scriptFile);
  if (!existsSync(scriptPath)) throw new Error(`${script.name} watermark script is missing.`);
  options.signal.throwIfAborted();

  const child = spawn(process.execPath, [
    scriptPath, options.inputPath, options.outputPath, "--overwrite", "--json", "--progress",
  ], {
    detached: process.platform !== "win32", windowsHide: true, stdio: ["ignore", "pipe", "pipe"],
    env: { ...process.env, TMPDIR: options.workDir, TMP: options.workDir, TEMP: options.workDir },
  });
  const abort = () => stopScript(child);
  options.signal.addEventListener("abort", abort, { once: true });
  let output = "";
  child.stdout.setEncoding("utf8").on("data", (chunk: string) => { output += chunk; });
  const activity = createInterface({ input: child.stderr });
  activity.on("line", (raw) => {
    const event = parseCustomWatermarkStep(raw);
    if (event && script.logCollapses.some((step) => step.id === event.id)) options.onStep(event.id, sanitizeLogLine(event.message));
    else options.onLog(sanitizeLogLine(raw));
  });
  try {
    const code = await new Promise<number | null>((done, fail) => {
      child.once("error", fail);
      child.once("close", done);
    });
    options.signal.throwIfAborted();
    let result: { status?: string; message?: string } = {};
    try { result = JSON.parse(output) ?? {}; } catch {}
    const message = typeof result.message === "string" ? sanitizeLogLine(result.message) : "";
    if (code !== 0 || result.status !== "cleaned") throw new Error(message || `${script.name} watermark script failed (exit ${code ?? "unknown"}).`);
  } finally {
    options.signal.removeEventListener("abort", abort);
    activity.close();
  }
}
