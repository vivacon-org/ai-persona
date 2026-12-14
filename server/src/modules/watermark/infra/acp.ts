import type { JsonObject, JsonValue } from "../../shared/domain/valueobject/json-value";
import type { AntigravityRemovalResult } from "./model/antigravity-removal-result";
import {
  spawn,
  spawnSync,
  type ChildProcess,
  type SpawnOptions,
  type SpawnSyncOptionsWithStringEncoding,
} from "node:child_process";
import { randomBytes } from "node:crypto";
import {
  copyFileSync,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { homedir, tmpdir } from "node:os";
import { basename, extname, join, resolve } from "node:path";
import { createInterface } from "node:readline";
import type { AntigravityAuthMode, AntigravityModel, AntigravityQuotaGroup } from "../domain/types";
import type { AcpEnvSetup } from "./model/acp-env-setup";
import type { AcpSessionHandle } from "./model/acp-session-handle";
import type { RawOption } from "./model/raw-option";
import type { RunAntigravityRemovalOpts } from "./model/run-antigravity-removal-opts";

export type { RunAntigravityRemovalOpts };

const PRIVATE_FIELDS: Set<string> = new Set([
  "authorization",
  "accesstoken",
  "refreshtoken",
  "apikey",
  "password",
  "secret",
  "sessionid",
  "threadid",
  "encryptedcontent",
  "rawinput",
  "rawoutput",
  "data",
]);
const CREDENTIAL_RE: RegExp =
  /(\bbearer\s+)([^\s",;]+)|(\b(?:api[_ -]?key|access[_ -]?token|refresh[_ -]?token|password)\b["\s]*[:=]["\s]*)([^\s",;]+)/gi;
const PROVIDER_KEY_RE: RegExp = /\b(?:sk-[a-zA-Z0-9_-]{20,}|AIza[a-zA-Z0-9_-]{30,})\b/g;
const ANSI_RE: RegExp = /\x1b\[[0-?]*[ -/]*[@-~]/g;
const UUID_RE: RegExp = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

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

function publicEvent(value: JsonValue | undefined): JsonValue | undefined {
  if (Array.isArray(value)) return value.map((entry) => publicEvent(entry) ?? null);
  if (value && typeof value === "object") {
    const obj: JsonObject = value as JsonObject;
    const kind: JsonValue | undefined = obj.type ?? obj.sessionUpdate;
    if (kind === "reasoning") {
      const out: JsonObject = {};
      for (const key of ["type", "sessionUpdate", "id"]) if (key in obj) out[key] = obj[key];
      return out;
    }
    if (kind === "image" || kind === "audio" || kind === "resource") return { type: kind };
    const out: JsonObject = {};
    for (const [key, entryValue] of Object.entries(obj)) {
      if (PRIVATE_FIELDS.has(key.toLowerCase().replace(/[^a-z]/g, ""))) continue;
      out[key] = publicEvent(entryValue);
    }
    return out;
  }
  return value;
}

const WIN_EXEC_EXT: RegExp = /\.(exe|cmd|bat|com)$/i;
const WIN_SHELL_EXT: RegExp = /\.(cmd|bat)$/i;

/** Spawns an executable safely across OSes (wraps .cmd/.bat with cmd.exe /c on Windows). */
export function spawnBin(executable: string, args: string[], options: SpawnOptions): ChildProcess {
  if (process.platform === "win32" && WIN_SHELL_EXT.test(executable)) {
    return spawn("cmd.exe", ["/c", executable, ...args], options);
  }
  return spawn(executable, args, options);
}

/** Synchronous version of spawnBin for short CLI probes/commands. */
export function spawnBinSync(executable: string, args: string[], options: SpawnSyncOptionsWithStringEncoding) {
  if (process.platform === "win32" && WIN_SHELL_EXT.test(executable)) {
    return spawnSync("cmd.exe", ["/c", executable, ...args], options);
  }
  return spawnSync(executable, args, options);
}

export function whichBin(name: string): string | null {
  const cmd: "which" | "where" = process.platform === "win32" ? "where" : "which";
  const result: import("node:child_process").SpawnSyncReturns<string> = spawnSync(cmd, [name], {
    encoding: "utf8",
    windowsHide: true,
  });
  if (result.status !== 0 || !result.stdout) return null;
  const existing: string[] = result.stdout
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line && existsSync(line));
  if (process.platform === "win32") {
    // Prefer real Windows executables/shims (.exe, .cmd, .bat) over extensionless POSIX scripts.
    return existing.find((candidate) => WIN_EXEC_EXT.test(candidate)) ?? existing[0] ?? null;
  }
  return existing[0] ?? null;
}

export function findAgyExecutable(): string | null {
  if (process.env.ANTIGRAVITY_CLI && existsSync(process.env.ANTIGRAVITY_CLI)) return process.env.ANTIGRAVITY_CLI;
  return whichBin("agy");
}

function findNonStorePython(name: string): string | null {
  const cmd: "which" | "where" = process.platform === "win32" ? "where" : "which";
  const result: import("node:child_process").SpawnSyncReturns<string> = spawnSync(cmd, [name], {
    encoding: "utf8",
    windowsHide: true,
  });
  if (result.status !== 0 || !result.stdout) return null;
  const candidates: string[] = result.stdout
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  return (
    candidates.find(
      (candidatePath) =>
        (process.platform !== "win32" || !candidatePath.toLowerCase().includes("windowsapps")) &&
        existsSync(candidatePath),
    ) ?? null
  );
}

export function findPythonExecutable(): string | null {
  if (process.env.WATERMARK_PYTHON && existsSync(process.env.WATERMARK_PYTHON)) return process.env.WATERMARK_PYTHON;
  const names: string[] = process.platform === "win32" ? ["python", "python3"] : ["python3", "python"];
  for (const name of names) {
    const found: string | null = findNonStorePython(name);
    if (found) return found;
  }
  return null;
}

/**
 * Prepares the Antigravity CLI environment for the selected auth mode:
 * - "oauth": personal Google sign-in via Antigravity CLI (strips API key env vars, like local-watermark-removal).
 * - "api-key": isolated temp --gemini-dir with modelProvider="gemini" and ANTIGRAVITY_API_KEY.
 */
export function buildAcpEnv(authMode: AntigravityAuthMode, apiKey: string): AcpEnvSetup {
  const env: NodeJS.ProcessEnv = { ...process.env };
  for (const envKey of [
    "GEMINI_API_KEY",
    "GOOGLE_API_KEY",
    "AGY_ADC_AUTH",
    "GOOGLE_APPLICATION_CREDENTIALS",
    "GOOGLE_CLOUD_PROJECT",
    "GOOGLE_CLOUD_LOCATION",
    "GOOGLE_CLOUD_QUOTA_PROJECT",
  ]) {
    delete env[envKey];
  }
  if (authMode === "api-key") {
    const key: string = apiKey.trim();
    if (!key) {
      throw new Error(
        "ANTIGRAVITY_API_KEY is not set. Add ANTIGRAVITY_API_KEY=... to your .env file and restart the server, or switch to OAuth.",
      );
    }
    const dir: string = mkdtempSync(join(tmpdir(), "aip-agy-key-"));
    const appDir: string = join(dir, "antigravity-cli");
    mkdirSync(appDir, { recursive: true });
    writeFileSync(join(appDir, "settings.json"), JSON.stringify({ modelProvider: "gemini" }), "utf8");
    env.GEMINI_API_KEY = key;
    return {
      env,
      extraArgs: ["--gemini-dir", dir],
      geminiDir: dir,
      cleanup: () => safeRm(dir),
    };
  }
  const profile: string = join(homedir(), ".gemini", "antigravity-cli", "settings.json");
  if (existsSync(profile)) {
    try {
      const raw: string = readFileSync(profile, "utf8").replace(/^\uFEFF/, "");
      const settings: JsonObject = JSON.parse(raw) as JsonObject;
      if (settings.useG1Credits === true) {
        throw new Error("Turn off Use AI Credits in Antigravity before running in OAuth mode.");
      }
      if (settings.modelProvider || settings.gcp) {
        throw new Error(
          "Select personal Google sign-in in Antigravity (clear modelProvider/gcp in ~/.gemini/antigravity-cli/settings.json).",
        );
      }
    } catch (error) {
      if (error instanceof Error && error.message.includes("Antigravity")) throw error;
    }
  }
  return { env, extraArgs: [], geminiDir: null, cleanup: () => {} };
}

type JsonRpcMessage = {
  id?: number;
  method?: string;
  params?: JsonObject;
  result?: JsonObject;
  error?: { code?: number; message?: string };
};

/** Discard only the conversation created for this repair. The CLI manages its own conversation storage. */
function discardAcpConversation(
  executable: string,
  sessionId: string,
  cwd: string,
  env: NodeJS.ProcessEnv,
): Promise<boolean> {
  if (!UUID_RE.test(sessionId)) return Promise.resolve(false);
  return new Promise((resolve) => {
    let cleanup: ChildProcess;
    try {
      cleanup = spawnBin(executable, ["conversations", "clean", "--yes", sessionId], {
        cwd,
        env,
        stdio: "ignore",
        windowsHide: true,
      });
    } catch {
      resolve(false);
      return;
    }
    const finish: (succeeded: boolean) => void = (succeeded: boolean) => {
      clearTimeout(timer);
      resolve(succeeded);
    };
    const timer: NodeJS.Timeout = setTimeout(() => {
      try {
        cleanup.kill();
      } catch {}
      finish(false);
    }, 10_000);
    cleanup.once("error", () => finish(false));
    cleanup.once("close", (code) => finish(code === 0));
  });
}

export async function openAcpSession(options: {
  cwd: string;
  authMode: AntigravityAuthMode;
  apiKey: string;
  onLog?: (line: string) => void;
  timeoutMs?: number;
  signal?: AbortSignal;
  retainFailedContext?: boolean;
}): Promise<AcpSessionHandle> {
  const executable: string | null = findAgyExecutable();
  if (!executable) throw new Error("Antigravity CLI (agy) was not found on PATH.");
  const envSetup: AcpEnvSetup = buildAcpEnv(options.authMode, options.apiKey);
  const args: string[] = [
    "acp",
    "--disable-telemetry",
    "--sandbox",
    "--include-default-customizations=false",
    ...envSetup.extraArgs,
  ];
  const proc: ChildProcess = spawnBin(executable, args, {
    cwd: options.cwd,
    env: envSetup.env,
    stdio: ["pipe", "pipe", "pipe"],
    windowsHide: true,
  });

  let seq: number = 0;
  let closed: boolean = false;
  let closePromise: Promise<void> | undefined;
  let sessionId: string | undefined;
  let permHandler: ((request: JsonObject) => string | null) | null = null;
  const pending: Map<
    number,
    {
      resolve: (value: JsonObject) => void;
      reject: (error: Error) => void;
      timer: ReturnType<typeof setTimeout> | undefined;
    }
  > = new Map<
    number,
    {
      resolve: (value: JsonObject) => void;
      reject: (error: Error) => void;
      timer: ReturnType<typeof setTimeout> | undefined;
    }
  >();
  let activeUpdate: ((update: JsonObject) => void) | null = null;

  const emit: (msg: string) => void = (msg: string) => {
    if (!options.onLog) return;
    for (const part of sanitizeLogLine(msg).split("\n")) {
      options.onLog(`IMPLEMENTATION_CLI Antigravity: ${part}`);
    }
  };

  const send: (payload: JsonObject) => void = (payload: JsonObject) => {
    if (!proc.stdin || proc.stdin.destroyed) return;
    proc.stdin.write(JSON.stringify({ jsonrpc: "2.0", ...payload }) + "\n");
  };

  const failAll: (err: Error) => void = (err: Error) => {
    for (const [id, entry] of pending) {
      clearTimeout(entry.timer);
      pending.delete(id);
      entry.reject(err);
    }
  };

  const rlOut: import("node:readline").Interface = createInterface({ input: proc.stdout! });
  rlOut.on("line", (line) => {
    let msg: JsonRpcMessage;
    try {
      const parsed: JsonValue = JSON.parse(line);
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("not obj");
      msg = parsed as JsonRpcMessage;
    } catch {
      emit(line);
      return;
    }
    if (options.onLog) {
      let entry: JsonObject;
      if (msg.method === "session/update") entry = (msg.params?.update ?? {}) as JsonObject;
      else if (msg.method) entry = { method: msg.method, request: msg.id !== undefined };
      else {
        entry = { response: msg.id, status: "received" };
        if (msg.error) entry.error = msg.error;
      }
      emit(JSON.stringify(publicEvent(entry)));
    }
    if (msg.method) {
      if (msg.id !== undefined) {
        if (msg.method === "session/request_permission") {
          const option: string | null = permHandler ? permHandler(msg.params ?? {}) : null;
          const outcome: { outcome: string; optionId: string } | { outcome: string; optionId?: never } = option
            ? { outcome: "selected", optionId: option }
            : { outcome: "cancelled" };
          send({ id: msg.id, result: { outcome } });
          emit(`tool permission · ${option ? "allow once" : "denied"}`);
        } else {
          send({ id: msg.id, error: { code: -32601, message: "Client tool unavailable." } });
        }
      } else if (msg.method === "session/update" && activeUpdate && msg.params?.update) {
        try {
          activeUpdate(msg.params.update as JsonObject);
        } catch (err) {
          failAll(err instanceof Error ? err : new Error(String(err)));
        }
      }
    } else if (msg.id !== undefined && pending.has(msg.id)) {
      const pendingRequest: {
        resolve: (value: JsonObject) => void;
        reject: (error: Error) => void;
        timer: ReturnType<typeof setTimeout> | undefined;
      } = pending.get(msg.id)!;
      clearTimeout(pendingRequest.timer);
      pending.delete(msg.id);
      if (msg.error) {
        const detail: string = String(msg.error.message || "ACP request failed.");
        if (detail.toLowerCase().includes("auth") || detail.toLowerCase().includes("api key")) {
          pendingRequest.reject(
            new Error(
              options.authMode === "oauth"
                ? "Sign in to Antigravity with your Google account (click Authenticate)."
                : "Antigravity API key authentication failed. Check ANTIGRAVITY_API_KEY in .env and restart the server.",
            ),
          );
        } else {
          pendingRequest.reject(new Error(`Antigravity rejected request: ${detail.slice(0, 240)}`));
        }
      } else {
        pendingRequest.resolve((msg.result ?? {}) as JsonObject);
      }
    }
  });

  const rlErr: import("node:readline").Interface = createInterface({ input: proc.stderr! });
  rlErr.on("line", (line) => {
    if (line.trim()) emit("stderr · " + line);
  });

  proc.on("error", (err) => failAll(err));
  proc.on("exit", () => {
    if (!closed) failAll(new Error("Antigravity CLI exited before completing the request."));
  });

  const closeSession: (outcome?: "output-saved") => Promise<void> = async (outcome?: "output-saved") => {
    closed = true;
    options.signal?.removeEventListener("abort", onAbort);
    failAll(new Error("Antigravity session closed."));
    try {
      proc.stdin?.end();
    } catch {}
    if (proc.exitCode === null && proc.signalCode === null) {
      await new Promise<void>((resolveExit) => {
        const done: () => void = () => {
          clearTimeout(killTimer);
          clearTimeout(timer);
          proc.off("exit", done);
          resolveExit();
        };
        const timer: NodeJS.Timeout = setTimeout(done, 4_000);
        const killTimer: NodeJS.Timeout = setTimeout(() => {
          try {
            proc.kill();
          } catch {
            done();
          }
        }, 500);
        proc.once("exit", done);
      });
    }
    rlOut.close();
    rlErr.close();
    try {
      if (outcome === "output-saved" && sessionId && options.authMode === "oauth") {
        const stopped: boolean = proc.exitCode !== null || proc.signalCode !== null;
        if (!stopped || !(await discardAcpConversation(executable, sessionId, options.cwd, envSetup.env))) {
          emit("could not clear this repair's saved conversation");
        }
      }
    } finally {
      // API-key repairs keep their isolated profile until output is saved.
      if (outcome === "output-saved" || !options.retainFailedContext) envSetup.cleanup();
    }
  };
  const close: (outcome?: "output-saved") => Promise<void> = (outcome?: "output-saved") =>
    (closePromise ??= closeSession(outcome));
  const onAbort: () => void = () => {
    void close();
  };

  if (options.signal) {
    if (options.signal.aborted) {
      await close();
      throw new Error("Operation cancelled.");
    }
    options.signal.addEventListener("abort", onAbort, { once: true });
  }

  const call: (
    method: string,
    params: JsonObject,
    onUpdate?: (update: JsonObject) => void,
    timeoutMs?: number | null,
  ) => Promise<JsonObject> = (
    method: string,
    params: JsonObject,
    onUpdate?: (update: JsonObject) => void,
    timeoutMs: number | null = options.timeoutMs ?? 30_000,
  ) => {
    if (closed) return Promise.reject(new Error("Antigravity session closed."));
    seq += 1;
    const id: number = seq;
    emit("request · " + method);
    if (onUpdate) activeUpdate = onUpdate;
    return new Promise<JsonObject>((resolveRequest, rejectRequest) => {
      const timer: NodeJS.Timeout | undefined =
        timeoutMs === null
          ? undefined
          : setTimeout(() => {
              pending.delete(id);
              rejectRequest(new Error(`Antigravity timed out during ${method}.`));
            }, timeoutMs);
      pending.set(id, {
        resolve: (value) => {
          if (onUpdate) activeUpdate = null;
          resolveRequest(value);
        },
        reject: (error) => {
          if (onUpdate) activeUpdate = null;
          rejectRequest(error);
        },
        timer,
      });
      send({ id, method, params });
    });
  };

  try {
    const info: JsonObject = await call("initialize", { protocolVersion: 1, clientCapabilities: {} });
    const session: JsonObject = await call("session/new", { cwd: options.cwd, mcpServers: [] });
    if (typeof session.sessionId === "string") sessionId = session.sessionId;
    return {
      session,
      info,
      geminiDir: envSetup.geminiDir,
      call,
      setPermission: (handler) => {
        permHandler = handler;
      },
      close,
      proc,
    };
  } catch (err) {
    await close();
    throw err;
  }
}

function modelsIn(session: JsonObject): {
  models: { id: string; name: string; default: boolean }[];
  configId: string | null;
} {
  const configOptions: RawOption[] = (session.configOptions as RawOption[] | undefined) ?? [];
  for (const option of configOptions) {
    if (option.category !== "model" || option.type !== "select") continue;
    const flat: Array<{ value?: string; name?: string }> = [];
    for (const entry of option.options ?? []) {
      if (Array.isArray(entry.options)) flat.push(...entry.options);
      else flat.push(entry);
    }
    return {
      models: flat
        .filter((item): item is { value: string; name: string } => Boolean(item.value && item.name))
        .map((item) => ({ id: item.value, name: item.name, default: item.value === option.currentValue })),
      configId: option.id ?? null,
    };
  }
  const choices: { currentModelId?: string; availableModels?: Array<{ modelId: string; name: string }> } =
    (session.models as
      { currentModelId?: string; availableModels?: Array<{ modelId: string; name: string }> } | undefined) ?? {};
  return {
    models: (choices.availableModels ?? []).map((item) => ({
      id: item.modelId,
      name: item.name,
      default: item.modelId === choices.currentModelId,
    })),
    configId: null,
  };
}

function effortOption(config: JsonObject | undefined): RawOption | null {
  const configOptions: RawOption[] = (config?.configOptions as RawOption[] | undefined) ?? [];
  return configOptions.find((option) => option.category === "thought_level" && option.type === "select") ?? null;
}

async function selectModel(handle: AcpSessionHandle, sessionId: string, model: string, configId: string | null) {
  if (configId) return handle.call("session/set_config_option", { sessionId, configId, value: model });
  return handle.call("session/set_model", { sessionId, modelId: model });
}

async function setSessionMode(handle: AcpSessionHandle, session: JsonObject, mode: string) {
  const sessionId: string = String(session.sessionId ?? "");
  const configOptions: RawOption[] = (session.configOptions as RawOption[] | undefined) ?? [];
  for (const option of configOptions) {
    if (option.category === "mode" && (option.options ?? []).some((optionItem) => optionItem.value === mode)) {
      const updated: JsonObject = await handle.call("session/set_config_option", {
        sessionId,
        configId: option.id,
        value: mode,
      });
      const applied: boolean = ((updated.configOptions as RawOption[] | undefined) ?? []).some(
        (optionItem) => optionItem.id === option.id && optionItem.currentValue === mode,
      );
      if (!applied) throw new Error(`Antigravity did not apply session mode: ${mode}.`);
      return;
    }
  }
  const modes: { availableModes?: Array<{ id: string }> } =
    (session.modes as { availableModes?: Array<{ id: string }> } | undefined) ?? {};
  if ((modes.availableModes ?? []).some((modeItem) => modeItem.id === mode)) {
    await handle.call("session/set_mode", { sessionId, modeId: mode });
    return;
  }
  throw new Error(`Antigravity does not offer session mode: ${mode}.`);
}

export async function readAntigravityModels(
  authMode: AntigravityAuthMode,
  apiKey: string,
): Promise<AntigravityModel[]> {
  const dir: string = mkdtempSync(join(tmpdir(), "aip-agy-models-"));
  try {
    const handle: AcpSessionHandle = await openAcpSession({ cwd: dir, authMode, apiKey, timeoutMs: 30_000 });
    try {
      const sessionId: string = String(handle.session.sessionId ?? "");
      const {
        models,
        configId,
      }: { models: { id: string; name: string; default: boolean }[]; configId: string | null } = modelsIn(
        handle.session,
      );
      const catalog: AntigravityModel[] = [];
      for (const model of models) {
        const modelConfig: JsonObject = model.default
          ? handle.session
          : await selectModel(handle, sessionId, model.id, configId);
        const effortOpt: RawOption | null = effortOption(modelConfig);
        catalog.push({
          id: model.id,
          name: model.name,
          default: model.default,
          efforts: (effortOpt?.options ?? [])
            .map((option) => option.value)
            .filter((value): value is string => Boolean(value)),
          defaultEffort: effortOpt?.currentValue ?? null,
        });
      }
      return catalog;
    } finally {
      await handle.close();
    }
  } finally {
    safeRm(dir);
  }
}

export function readAntigravityQuota(): { groups?: AntigravityQuotaGroup[]; error?: string; updatedAt: number } {
  const executable: string | null = findAgyExecutable();
  if (!executable) return { error: "Antigravity CLI not found.", updatedAt: Date.now() };
  let envSetup: AcpEnvSetup;
  try {
    envSetup = buildAcpEnv("oauth", "");
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Antigravity usage unavailable.", updatedAt: Date.now() };
  }
  try {
    const result: import("node:child_process").SpawnSyncReturns<string> = spawnBinSync(
      executable,
      ["usage", "--json"],
      {
        env: envSetup.env,
        encoding: "utf8",
        timeout: 20_000,
        windowsHide: true,
      },
    );
    if (result.status !== 0 || !result.stdout)
      return { error: "Antigravity usage is temporarily unavailable.", updatedAt: Date.now() };
    const parsed: {
      status?: string;
      command?: {
        name?: string;
        data?: {
          groups?: Array<{
            name: string;
            description?: string;
            buckets?: Array<{ name?: string; window?: string; remaining_fraction?: number; reset_time?: string }>;
          }>;
        };
      };
    } = JSON.parse(result.stdout.replace(/^\uFEFF/, "")) as {
      status?: string;
      command?: {
        name?: string;
        data?: {
          groups?: Array<{
            name: string;
            description?: string;
            buckets?: Array<{ name?: string; window?: string; remaining_fraction?: number; reset_time?: string }>;
          }>;
        };
      };
    };
    if (parsed.status !== "SUCCESS" || parsed.command?.name !== "usage") {
      return { error: "Antigravity did not return a usage report.", updatedAt: Date.now() };
    }
    const groups: AntigravityQuotaGroup[] = (parsed.command.data?.groups ?? []).map((group) => ({
      name: group.name,
      description: group.description ?? null,
      windows: (group.buckets ?? []).map((bucket) => {
        const fraction: number | undefined = bucket.remaining_fraction;
        let resetsAt: string | null = null;
        if (typeof bucket.reset_time === "string") {
          const resetDate: Date = new Date(bucket.reset_time);
          if (Number.isFinite(resetDate.getTime()) && resetDate.getTime() > 0) resetsAt = resetDate.toISOString();
        }
        return {
          name: bucket.name || bucket.window || "Remaining",
          remaining: typeof fraction === "number" && fraction >= 0 && fraction <= 1 ? fraction * 100 : null,
          resetsAt,
        };
      }),
    }));
    return { groups, updatedAt: Date.now() };
  } catch {
    return { error: "Antigravity usage is temporarily unavailable.", updatedAt: Date.now() };
  } finally {
    envSetup.cleanup();
  }
}

const WRITE_PROBE_PY: string = `from pathlib import Path
import subprocess

workspace = Path(__file__).resolve().parent
probe = workspace / "studio-probe"
probe.mkdir()
subprocess.run(
    ["ffmpeg", "-nostdin", "-v", "error", "-f", "lavfi", "-i",
     "color=black:size=16x16:rate=1", "-frames:v", "1", "-c:v", "libx264",
     str(probe / "probe.mp4")],
    check=True,
)
(probe / "probe.mp4").unlink()
probe.rmdir()
(workspace / "studio-write-ready").write_text("ready", encoding="utf-8")
`;

function regularJobFile(folder: string, name: string): string | null {
  const full: string = join(folder, name);
  try {
    const fileStats: import("node:fs").Stats = lstatSync(full);
    if (!fileStats.isFile() || fileStats.isSymbolicLink()) return null;
    const expected: string = join(realpathSync(folder), name);
    const actual: string = realpathSync(full);
    if (process.platform === "win32" ? actual.toLowerCase() !== expected.toLowerCase() : actual !== expected)
      return null;
    return full;
  } catch {
    return null;
  }
}

function pythonScriptCommand(pythonExe: string, scriptPath: string): string {
  const resolvedPython: string = realpathSync(pythonExe);
  if (process.platform === "win32") {
    const pyArg: string = resolvedPython.includes(" ") ? `& '${resolvedPython.replace(/'/g, "''")}'` : resolvedPython;
    const scArg: string = `'${scriptPath.replace(/'/g, "''")}'`;
    return `${pyArg} ${scArg}`;
  }
  const quoteArg: (arg: string) => string = (arg: string) => `'${arg.replace(/'/g, "'\\''")}'`;
  return `${quoteArg(resolvedPython)} ${quoteArg(scriptPath)}`;
}

function findNativeScratch(sessionId: string, customGeminiDir: string | null): string {
  if (!UUID_RE.test(sessionId)) throw new Error("Antigravity did not return a valid session ID.");
  const roots: string[] = customGeminiDir
    ? [join(customGeminiDir, "antigravity-cli", "brain", sessionId)]
    : [join(homedir(), ".gemini", "antigravity-cli", "brain", sessionId)];
  for (const sessionBrain of roots) {
    const scratch: string = join(sessionBrain, "scratch");
    if (existsSync(scratch) && statSync(scratch).isDirectory()) return realpathSync(scratch);
    if (existsSync(sessionBrain) && statSync(sessionBrain).isDirectory()) {
      mkdirSync(scratch, { recursive: true });
      return realpathSync(scratch);
    }
  }
  throw new Error("Antigravity did not expose its native sandbox scratch directory.");
}

const SHELL_UNSAFE_RE: RegExp = /[;|`<>\r\n]|\$\(|&&/;

function tokenizeCommand(cmd: string): string[] | null {
  let trimmed: string = cmd.trim();
  if (!trimmed || SHELL_UNSAFE_RE.test(trimmed)) return null;
  if (trimmed.startsWith("& ")) trimmed = trimmed.slice(2).trim();
  const tokens: string[] = [];
  let index: number = 0;
  while (index < trimmed.length) {
    while (index < trimmed.length && /\s/.test(trimmed.charAt(index))) index++;
    if (index >= trimmed.length) break;
    let token: string = "";
    const quote: string | undefined = trimmed[index];
    if (quote === "'" || quote === '"') {
      index++;
      while (index < trimmed.length) {
        if (quote === "'" && trimmed[index] === "'" && trimmed[index + 1] === "'") {
          token += "'";
          index += 2;
          continue;
        }
        if (trimmed[index] === quote) {
          index++;
          break;
        }
        token += trimmed[index++];
      }
    } else {
      while (index < trimmed.length && !/\s/.test(trimmed.charAt(index))) token += trimmed.charAt(index++);
    }
    tokens.push(token);
  }
  return tokens;
}

function normPath(filePath: string): string {
  const resolved: string = resolve(filePath);
  return process.platform === "win32" ? resolved.toLowerCase() : resolved;
}

/** Validates that a command runs ONLY `<python> <folder>/<scriptName>` with no extra flags or shell chaining. */
export function matchesPythonScript(
  requested: string,
  expectedCommand: string,
  pythonExe: string,
  folder: string,
  scriptName: string,
  cwd?: string,
): boolean {
  if (requested.trim() === expectedCommand) return true;
  const tokens: string[] | null = tokenizeCommand(requested);
  if (!tokens || tokens.length !== 2) return false;
  const [exeTok, scriptTok]: string[] = tokens;
  if (!exeTok || !scriptTok) return false;
  const lowerExe: string = exeTok.toLowerCase();
  const scriptFile: string | null = regularJobFile(folder, scriptName);
  if (!scriptFile) return false;
  let expectedPy: string;
  let expectedScript: string;
  try {
    expectedPy = normPath(realpathSync(pythonExe));
    expectedScript = normPath(realpathSync(scriptFile));
  } catch {
    return false;
  }
  const exeOk: boolean =
    lowerExe === "python" || lowerExe === "python.exe" || lowerExe === "python3" || normPath(exeTok) === expectedPy;
  if (!exeOk) return false;
  const candidates: string[] = [scriptTok, join(folder, scriptTok), ...(cwd ? [join(cwd, scriptTok)] : [])];
  return candidates.some((candidate) => {
    try {
      return existsSync(candidate) && normPath(realpathSync(candidate)) === expectedScript;
    } catch {
      return false;
    }
  });
}

function extractCommandLine(event: JsonObject, tool?: JsonObject): { cmd: string; raw: JsonObject } {
  const raw: JsonObject = {
    ...((event.args ?? {}) as JsonObject),
    ...((event.rawInput ?? {}) as JsonObject),
    ...((tool?.args ?? {}) as JsonObject),
    ...((tool?.rawInput ?? {}) as JsonObject),
  };
  const requested: string | number | boolean | JsonObject | JsonValue[] =
    raw.CommandLine ?? raw.command ?? raw.commandLine ?? tool?.title ?? event.title ?? "";
  return { cmd: typeof requested === "string" ? requested.trim() : "", raw };
}

function editorPermission(
  folder: string,
  expectedCommand: string,
  pythonExe: string,
  updates: Map<string, JsonObject>,
  request: JsonObject,
  scriptName: string,
  initialDir: string,
): string | null {
  const tool: JsonObject = (request.toolCall ?? {}) as JsonObject;
  const event: JsonObject = updates.get(String(tool.toolCallId ?? "")) ?? {};
  const kind: JsonValue | undefined = tool.kind ?? event.kind;
  const name: string | number | boolean | JsonObject | JsonValue[] = event.name ?? "run_command";
  if (kind !== "execute" || name !== "run_command") return null;

  for (const item of [request, tool, event]) {
    const meta: JsonObject = (item._meta ?? {}) as JsonObject;
    const native: JsonObject = (meta.antigravity ?? {}) as JsonObject;
    const review: JsonObject = (native.autoReview ?? {}) as JsonObject;
    const trigger: JsonValue | undefined = ((review.trigger ?? {}) as JsonObject).type;
    if (trigger !== undefined && trigger !== null && trigger !== "default_fallback") return null;
  }

  const { cmd: requested, raw }: { cmd: string; raw: JsonObject } = extractCommandLine(event, tool);
  let reqCwd: string | undefined;
  const allowedCwds: Set<string> = new Set([
    ".",
    folder,
    folder.replace(/\\/g, "/"),
    initialDir,
    initialDir.replace(/\\/g, "/"),
  ]);
  for (const key of ["Cwd", "cwd", "WorkDir", "WorkingDirectory", "workingDirectory", "Directory"]) {
    if (raw[key]) {
      const val: string = String(raw[key]);
      if (!allowedCwds.has(val)) return null;
      reqCwd = val === "." ? initialDir : val;
    }
  }
  for (const key of ["Unsandboxed", "unsandboxed", "BypassSandbox", "bypassSandbox"]) {
    if (raw[key]) return null;
  }
  if (!regularJobFile(folder, scriptName)) return null;
  if (!requested || !matchesPythonScript(requested, expectedCommand, pythonExe, folder, scriptName, reqCwd))
    return null;

  const options: { kind?: string; name?: string; optionId?: string }[] =
    (request.options as Array<{ kind?: string; name?: string; optionId?: string }> | undefined) ?? [];
  for (const opt of options) {
    const label: string = String(opt.name ?? "").toLowerCase();
    if (opt.kind === "allow_once" && !["bypass", "unsandbox", "outside"].some((word) => label.includes(word))) {
      return opt.optionId ?? null;
    }
  }
  return null;
}

function normalizeCapturedRepairScript(
  raw: string,
  stagingDir: string,
  localSourcePath: string,
  sourceFileName: string,
): string {
  let out: string = raw;
  const replacements: Array<[string, string]> = [
    [localSourcePath, sourceFileName],
    [localSourcePath.replace(/\\/g, "/"), sourceFileName],
    [localSourcePath.replace(/\\/g, "\\\\"), sourceFileName],
    [stagingDir + "\\", ""],
    [stagingDir + "/", ""],
    [stagingDir.replace(/\\/g, "/") + "/", ""],
    [stagingDir.replace(/\\/g, "\\\\") + "\\\\", ""],
    [stagingDir, "."],
    [stagingDir.replace(/\\/g, "/"), "."],
    [stagingDir.replace(/\\/g, "\\\\"), "."],
  ];
  for (const [needle, repl] of replacements) {
    if (needle && out.includes(needle)) {
      out = out.split(needle).join(repl);
    }
  }
  return out;
}

/**
 * Runs a single Antigravity ACP edit session in its native sandbox scratch directory.
 * Mirrors local-watermark-removal/antigravity_video.py for both videos and images, with no separate review step.
 */
export async function runAntigravityRemoval(
  options: RunAntigravityRemovalOpts,
): Promise<AntigravityRemovalResult | void> {
  const pythonExe: string | null = findPythonExecutable();
  if (!pythonExe) throw new Error("Python was not found on PATH.");

  const initialDir: string = realpathSync(mkdtempSync(join(tmpdir(), "aip-wm-agy-")));
  let handle: AcpSessionHandle | null = null;
  let staging: string | null = null;
  let outcome: "output-saved" | undefined;
  try {
    handle = await openAcpSession({
      cwd: initialDir,
      authMode: options.authMode,
      apiKey: options.apiKey,
      onLog: options.onLog,
      timeoutMs: 30_000,
      signal: options.signal,
      retainFailedContext: true,
    });
    const sessionId: string = String(handle.session.sessionId ?? "");
    const scratch: string = findNativeScratch(sessionId, handle.geminiDir);
    staging = realpathSync(mkdtempSync(join(scratch, "studio-render-")));
    options.onPhase("Staging the render in the Antigravity session scratch directory");
    options.onLog("PHASE Staging the render in the Antigravity session scratch directory");

    const ext: string = extname(options.sourcePath).toLowerCase() || (options.kind === "video" ? ".mp4" : ".png");
    const candidateName: string = options.kind === "video" ? "candidate.mp4" : `candidate${ext}`;
    const partialName: string = options.kind === "video" ? "candidate.partial.mp4" : `candidate.partial${ext}`;
    const localSource: string = join(staging, "source" + ext);
    copyFileSync(options.sourcePath, localSource);
    for (const reference of options.referenceImages) {
      copyFileSync(reference.path, join(staging, basename(reference.path)));
    }

    const probeScript: string = join(staging, "studio_write_probe.py");
    writeFileSync(probeScript, WRITE_PROBE_PY, "utf8");
    const probeCommand: string = pythonScriptCommand(pythonExe, probeScript);
    const repairCommand: string = pythonScriptCommand(pythonExe, join(staging, "repair.py"));

    const dimNote: string = options.frameSize
      ? `The source dimensions are ${options.frameSize.width}x${options.frameSize.height}. `
      : "";

    const prompt: string =
      options.kind === "video"
        ? `Use your native session scratch workspace at ${staging}. Create a real MP4 there. ` +
          `Before analyzing the video, run exactly ${probeCommand}. ` +
          `Wait for it to finish. It is a read/write test for Python and FFmpeg. Stop if it fails; do not edit the probe or its marker. ` +
          dimNote +
          `The required deliverable is a complete, playable video with all visible watermarks/logos cleanly removed. ` +
          `Work directly in this session. Do not delegate to other agents or run orchestration workflows. ` +
          `Inspect the attached sampled frames to locate every visible watermark or logo overlay and choose an initial repair in one short analysis pass. ` +
          `Then run the full render. Do not spend this turn on alternative sweeps or comparison PNGs. ` +
          `The untouched working input is ${localSource}. Create ${join(staging, "repair.py")}, then run exactly ${repairCommand}. ` +
          `Only the probe and repair commands are approved by the client. ` +
          `At the start of repair.py, change the Python working directory to the directory containing that script. ` +
          `Put FFmpeg and ffprobe calls inside the Python script using subprocess argument lists. ` +
          `Keep all inputs, temporary frames, and output inside this workspace. Do not install packages or request to bypass the sandbox. ` +
          `Use FFmpeg and available local Python libraries (e.g. numpy + rawvideo pipe or ffmpeg filters like delogo/removelogo). ` +
          `For a translucent static watermark, estimate its shape and alpha from frames and reverse the blend where possible; otherwise repair smoothly to match surrounding motion and texture. ` +
          `Preserve frame dimensions, timing, background detail, and audio. Render to ${partialName}, verify with ffprobe, then atomically rename to ${candidateName}. ` +
          `Finish as soon as ${candidateName} exists.`
        : `Use your native session scratch workspace at ${staging}. Create a clean repaired image there. ` +
          `Before analyzing the image, run exactly ${probeCommand}. ` +
          `Wait for it to finish. It is a read/write test for Python and FFmpeg. Stop if it fails; do not edit the probe or its marker. ` +
          dimNote +
          `The required deliverable is the repaired image with all visible watermarks/logos/text overlays cleanly removed. ` +
          `Work directly in this session. Do not delegate to other agents or run orchestration workflows. ` +
          `Inspect the attached image carefully to locate every visible watermark and choose the cleanest repair in one short analysis pass. ` +
          `The untouched working input is ${localSource}. Create ${join(staging, "repair.py")}, then run exactly ${repairCommand}. ` +
          `Only the probe and repair commands are approved by the client. ` +
          `At the start of repair.py, change the Python working directory to the directory containing that script. ` +
          `Keep all inputs, temporary files, and output inside this workspace. Do not install packages or request to bypass the sandbox. ` +
          `Use FFmpeg and available local Python libraries (e.g. numpy + ffmpeg raw RGB pipe, delogo, blur/patch blending, or reverse-alpha unblending for translucent logos). ` +
          `Preserve exact image dimensions, aspect ratio, colors, and surrounding detail. Render to ${partialName}, verify dimensions, then atomically rename to ${candidateName}. ` +
          `Finish as soon as ${candidateName} exists.`;

    const content: Array<JsonObject> = [{ type: "text", text: prompt }];
    for (const reference of options.referenceImages) {
      const data: string = readFileSync(reference.path).toString("base64");
      content.push({ type: "image", mimeType: reference.mime, data });
    }

    const updates: Map<string, JsonObject> = new Map<string, JsonObject>();
    const agentText: string[] = [];
    let probeCompleted: boolean = false;

    const probeReady: () => boolean = () => {
      const marker: string | null = regularJobFile(staging!, "studio-write-ready");
      return Boolean(marker && statSync(marker).size === 5 && readFileSync(marker, "utf8") === "ready");
    };

    const syncProbeDone: () => boolean = () => {
      if (!probeCompleted && probeReady()) {
        probeCompleted = true;
        options.onLog("IMPLEMENTATION_CLI Antigravity: Python and FFmpeg sandbox write probe passed");
        options.onPhase("Workspace ready · analyzing watermark");
      }
      return probeCompleted;
    };

    handle.setPermission((request) => {
      syncProbeDone();
      const probeFile: string | null = regularJobFile(staging!, "studio_write_probe.py");
      if (probeFile && readFileSync(probeFile, "utf8") === WRITE_PROBE_PY) {
        const optionId: string | null = editorPermission(
          staging!,
          probeCommand,
          pythonExe,
          updates,
          request,
          "studio_write_probe.py",
          initialDir,
        );
        if (optionId) return optionId;
      }
      if (!syncProbeDone()) return null;
      return editorPermission(staging!, repairCommand, pythonExe, updates, request, "repair.py", initialDir);
    });

    await setSessionMode(handle, handle.session, "accept-edits");
    options.onLog("IMPLEMENTATION_CLI Antigravity: mode · accept-edits");

    const { models, configId }: { models: { id: string; name: string; default: boolean }[]; configId: string | null } =
      modelsIn(handle.session);
    const chosenModel: string | undefined = options.model || models.find((model) => model.default)?.id || models[0]?.id;
    if (!chosenModel || !models.some((model) => model.id === chosenModel)) {
      throw new Error("Selected Antigravity model is not available on this account.");
    }
    const modelConfig: JsonObject = await selectModel(handle, sessionId, chosenModel, configId);
    options.onLog(`IMPLEMENTATION_CLI Antigravity: model · ${chosenModel}`);
    if (options.effort) {
      const effortOpt: RawOption | null = effortOption(modelConfig);
      if (!effortOpt || !(effortOpt.options ?? []).some((option) => option.value === options.effort)) {
        throw new Error("Selected effort is not offered by this Antigravity model.");
      }
      await handle.call("session/set_config_option", { sessionId, configId: effortOpt.id, value: options.effort });
      options.onLog(`IMPLEMENTATION_CLI Antigravity: effort · ${options.effort}`);
    }

    options.onPhase(`Antigravity is removing watermark from your ${options.kind}`);
    options.onLog(`PHASE Antigravity is editing and rendering the ${options.kind}`);

    let rejectedCandidateVersion: string | undefined;
    const findValidatedCandidate: () => string | null = () => {
      const candidate: string | null = regularJobFile(staging!, candidateName);
      if (!candidate || !syncProbeDone()) return null;
      const stat: import("node:fs").Stats | undefined = statSync(candidate, { throwIfNoEntry: false });
      if (!stat?.size) return null;
      const version: string = `${stat.ino}:${stat.ctimeMs}:${stat.mtimeMs}:${stat.size}`;
      if (version === rejectedCandidateVersion) return null;
      if (options.validateOutput(candidate)) return candidate;
      rejectedCandidateVersion = version;
      return null;
    };

    let outputPoll: ReturnType<typeof setInterval> | undefined;
    const outputReady: Promise<string> = new Promise<string>((resolve, reject) => {
      // A finished file may already exist while ACP is still waiting on a tool update.
      outputPoll = setInterval(() => {
        try {
          const candidate: string | null = findValidatedCandidate();
          if (candidate) resolve(candidate);
        } catch (error) {
          reject(error);
        }
      }, 500);
    });
    let stopReason: string;
    let validatedCandidate: string | null = null;
    try {
      const turn: Promise<JsonObject> = handle.call(
        "session/prompt",
        { sessionId, prompt: content },
        (update) => {
          const kind: JsonValue | undefined = update.sessionUpdate;
          if (kind === "agent_message_chunk") {
            const block: JsonObject = (update.content ?? {}) as JsonObject;
            if (block.type === "text" && typeof block.text === "string") agentText.push(block.text);
          }
          const callId: string = update.toolCallId ? String(update.toolCallId) : "";
          if ((kind === "tool_call" || kind === "tool_call_update") && callId) {
            const prev: JsonObject = updates.get(callId) ?? {};
            const merged: { [x: string]: JsonValue | undefined } = { ...prev, ...update };
            updates.set(callId, merged);
            const { cmd }: { cmd: string; raw: JsonObject } = extractCommandLine(merged);
            const toolStatus: string = String(merged.status ?? "");
            const isProbe: boolean = Boolean(
              cmd && matchesPythonScript(cmd, probeCommand, pythonExe, staging!, "studio_write_probe.py", initialDir),
            );
            if (toolStatus === "completed" || toolStatus === "failed") {
              if (isProbe) {
                if (toolStatus !== "completed" || !probeReady()) {
                  throw new Error("Antigravity could not write in its sandbox workspace. The repair was not started.");
                }
                syncProbeDone();
              } else {
                syncProbeDone();
              }
            }
          }
        },
        null,
      );
      const result: string | JsonObject = await Promise.race([turn, outputReady]);
      if (typeof result === "string") {
        validatedCandidate = result;
        stopReason = "candidate_ready";
      } else {
        stopReason = String(result.stopReason ?? "end_turn");
      }
    } finally {
      clearInterval(outputPoll);
    }

    syncProbeDone();
    options.onLog(`IMPLEMENTATION_CLI Antigravity: turn finished · ${stopReason}`);
    const note: string = agentText.join("").replace(/\s+/g, " ").trim().slice(0, 260);
    if (/Error 429|exceeded your current quota/i.test(note)) {
      throw new Error(`Antigravity quota exceeded (429): ${note}`);
    }
    if (!probeCompleted) {
      throw new Error(
        note
          ? `Antigravity did not complete the sandbox write probe (${stopReason}): ${note}`
          : `Antigravity did not complete the sandbox write probe (stop reason: ${stopReason}). The repair was not started.`,
      );
    }
    options.signal.throwIfAborted();
    const candidate: string | null = validatedCandidate ?? regularJobFile(staging, candidateName);
    if (!candidate || statSync(candidate).size === 0) {
      throw new Error(
        note
          ? `Antigravity did not write ${candidateName} (${stopReason}): ${note}`
          : `Antigravity did not write ${candidateName} (stop reason: ${stopReason}).`,
      );
    }
    if (!validatedCandidate && !options.validateOutput(candidate)) {
      throw new Error(`The repaired ${options.kind} did not match the original dimensions or could not be decoded.`);
    }
    mkdirSync(resolve(options.outputPath, ".."), { recursive: true });
    copyFileSync(candidate, options.outputPath);
    outcome = "output-saved";
    options.onOutputReady?.();
    let repairScript: string | undefined;
    try {
      const repairFile: string | null = regularJobFile(staging, "repair.py");
      if (repairFile) {
        const rawRepair: string = readFileSync(repairFile, "utf8");
        if (rawRepair.trim()) {
          repairScript = normalizeCapturedRepairScript(rawRepair, staging, localSource, "source" + ext);
        }
      }
    } catch {}
    return {
      agentSummary: agentText.join("").replace(/\s+/g, " ").trim().slice(0, 1200),
      ...(repairScript ? { repairScript } : {}),
      sourceExt: ext,
      candidateName,
    };
  } finally {
    handle?.setPermission(null);
    if (handle) await handle.close(outcome);
    if (staging) safeRm(staging);
    safeRm(initialDir);
  }
}

export function extractLoginUrl(line: string): string | null {
  const matches: RegExpMatchArray | [] = line.match(/https:\/\/[^\s\x1b<>"']+/g) ?? [];
  for (const raw of matches) {
    try {
      const parsedUrl: import("node:url").URL = new URL(raw.replace(/[.,)]+$/, ""));
      if (parsedUrl.hostname === "accounts.google.com" && parsedUrl.pathname.length > 1) return parsedUrl.toString();
    } catch {}
  }
  return null;
}

export function randomId(bytes = 12): string {
  return randomBytes(bytes).toString("hex");
}

export type { AntigravityRemovalResult };
