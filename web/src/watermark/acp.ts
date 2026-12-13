import { spawn, spawnSync, type ChildProcess, type SpawnOptions, type SpawnSyncOptionsWithStringEncoding } from "node:child_process";
import { randomBytes } from "node:crypto";
import { copyFileSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { basename, extname, join, resolve } from "node:path";
import { createInterface } from "node:readline";
import type { AntigravityAuthMode, AntigravityModel, AntigravityQuotaGroup, WatermarkMediaKind } from "./types";

const PRIVATE_FIELDS = new Set([
  "authorization", "accesstoken", "refreshtoken", "apikey", "password", "secret",
  "sessionid", "threadid", "encryptedcontent", "rawinput", "rawoutput", "data",
]);
const CREDENTIAL_RE = /(\bbearer\s+)([^\s",;]+)|(\b(?:api[_ -]?key|access[_ -]?token|refresh[_ -]?token|password)\b["\s]*[:=]["\s]*)([^\s",;]+)/gi;
const PROVIDER_KEY_RE = /\b(?:sk-[a-zA-Z0-9_-]{20,}|AIza[a-zA-Z0-9_-]{30,})\b/g;
const ANSI_RE = /\x1b\[[0-?]*[ -/]*[@-~]/g;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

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
    .replace(CREDENTIAL_RE, (_m, b1, _v1, k1) => (b1 || k1 || "") + "[redacted]")
    .replace(PROVIDER_KEY_RE, "[redacted]");
}

export function publicEvent(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(publicEvent);
  if (value && typeof value === "object") {
    const obj = value as Record<string, unknown>;
    const kind = obj.type ?? obj.sessionUpdate;
    if (kind === "reasoning") {
      const out: Record<string, unknown> = {};
      for (const k of ["type", "sessionUpdate", "id"]) if (k in obj) out[k] = obj[k];
      return out;
    }
    if (kind === "image" || kind === "audio" || kind === "resource") return { type: kind };
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(obj)) {
      if (PRIVATE_FIELDS.has(k.toLowerCase().replace(/[^a-z]/g, ""))) continue;
      out[k] = publicEvent(v);
    }
    return out;
  }
  return value;
}

const WIN_EXEC_EXT = /\.(exe|cmd|bat|com)$/i;
const WIN_SHELL_EXT = /\.(cmd|bat)$/i;

/** Spawns an executable safely across OSes (wraps .cmd/.bat with cmd.exe /c on Windows). */
export function spawnBin(exe: string, args: string[], opts: SpawnOptions): ChildProcess {
  if (process.platform === "win32" && WIN_SHELL_EXT.test(exe)) {
    return spawn("cmd.exe", ["/c", exe, ...args], opts);
  }
  return spawn(exe, args, opts);
}

/** Synchronous version of spawnBin for short CLI probes/commands. */
export function spawnBinSync(exe: string, args: string[], opts: SpawnSyncOptionsWithStringEncoding) {
  if (process.platform === "win32" && WIN_SHELL_EXT.test(exe)) {
    return spawnSync("cmd.exe", ["/c", exe, ...args], opts);
  }
  return spawnSync(exe, args, opts);
}

export function whichBin(name: string): string | null {
  const cmd = process.platform === "win32" ? "where" : "which";
  const r = spawnSync(cmd, [name], { encoding: "utf8", windowsHide: true });
  if (r.status !== 0 || !r.stdout) return null;
  const existing = r.stdout.split(/\r?\n/).map((s) => s.trim()).filter((s) => s && existsSync(s));
  if (process.platform === "win32") {
    // Prefer real Windows executables/shims (.exe, .cmd, .bat) over extensionless POSIX scripts.
    return existing.find((s) => WIN_EXEC_EXT.test(s)) ?? existing[0] ?? null;
  }
  return existing[0] ?? null;
}

export function findAgyExecutable(): string | null {
  if (process.env.ANTIGRAVITY_CLI && existsSync(process.env.ANTIGRAVITY_CLI)) return process.env.ANTIGRAVITY_CLI;
  return whichBin("agy");
}

function findNonStorePython(name: string): string | null {
  const cmd = process.platform === "win32" ? "where" : "which";
  const r = spawnSync(cmd, [name], { encoding: "utf8", windowsHide: true });
  if (r.status !== 0 || !r.stdout) return null;
  const candidates = r.stdout.split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
  return candidates.find((p) => (process.platform !== "win32" || !p.toLowerCase().includes("windowsapps")) && existsSync(p)) ?? null;
}

export function findPythonExecutable(): string | null {
  if (process.env.WATERMARK_PYTHON && existsSync(process.env.WATERMARK_PYTHON)) return process.env.WATERMARK_PYTHON;
  const names = process.platform === "win32" ? ["python", "python3"] : ["python3", "python"];
  for (const name of names) {
    const found = findNonStorePython(name);
    if (found) return found;
  }
  return null;
}

interface AcpEnvSetup {
  env: NodeJS.ProcessEnv;
  extraArgs: string[];
  geminiDir: string | null;
  cleanup: () => void;
}

/**
 * Prepares the Antigravity CLI environment for the selected auth mode:
 * - "oauth": personal Google sign-in via Antigravity CLI (strips API key env vars, like local-watermark-removal).
 * - "api-key": isolated temp --gemini-dir with modelProvider="gemini" and ANTIGRAVITY_API_KEY.
 */
export function buildAcpEnv(authMode: AntigravityAuthMode, apiKey: string): AcpEnvSetup {
  const env: NodeJS.ProcessEnv = { ...process.env };
  for (const k of [
    "GEMINI_API_KEY", "GOOGLE_API_KEY", "AGY_ADC_AUTH",
    "GOOGLE_APPLICATION_CREDENTIALS", "GOOGLE_CLOUD_PROJECT", "GOOGLE_CLOUD_LOCATION", "GOOGLE_CLOUD_QUOTA_PROJECT",
  ]) {
    delete env[k];
  }
  if (authMode === "api-key") {
    const key = apiKey.trim();
    if (!key) {
      throw new Error("ANTIGRAVITY_API_KEY is not set. Add ANTIGRAVITY_API_KEY=... to your .env file and restart the server, or switch to OAuth.");
    }
    const dir = mkdtempSync(join(tmpdir(), "aip-agy-key-"));
    const appDir = join(dir, "antigravity-cli");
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
  const profile = join(homedir(), ".gemini", "antigravity-cli", "settings.json");
  if (existsSync(profile)) {
    try {
      const raw = readFileSync(profile, "utf8").replace(/^\uFEFF/, "");
      const settings = JSON.parse(raw) as Record<string, unknown>;
      if (settings.useG1Credits === true) {
        throw new Error("Turn off Use AI Credits in Antigravity before running in OAuth mode.");
      }
      if (settings.modelProvider || settings.gcp) {
        throw new Error("Select personal Google sign-in in Antigravity (clear modelProvider/gcp in ~/.gemini/antigravity-cli/settings.json).");
      }
    } catch (e) {
      if (e instanceof Error && e.message.includes("Antigravity")) throw e;
    }
  }
  return { env, extraArgs: [], geminiDir: null, cleanup: () => {} };
}

type JsonRpcMessage = {
  id?: number;
  method?: string;
  params?: Record<string, unknown>;
  result?: Record<string, unknown>;
  error?: { code?: number; message?: string };
};

interface AcpSessionHandle {
  session: Record<string, unknown>;
  info: Record<string, unknown>;
  geminiDir: string | null;
  call: (method: string, params: Record<string, unknown>, onUpdate?: (u: Record<string, unknown>) => void, timeoutMs?: number) => Promise<Record<string, unknown>>;
  setPermission: (fn: ((req: Record<string, unknown>) => string | null) | null) => void;
  close: (outcome?: "output-saved") => Promise<void>;
  proc: ChildProcess;
}

/** Discard only the conversation created for this repair. The CLI manages its own conversation storage. */
function discardAcpConversation(exe: string, sessionId: string, cwd: string, env: NodeJS.ProcessEnv): Promise<boolean> {
  if (!UUID_RE.test(sessionId)) return Promise.resolve(false);
  return new Promise((resolve) => {
    let cleanup: ChildProcess;
    try {
      cleanup = spawnBin(exe, ["conversations", "clean", "--yes", sessionId], { cwd, env, stdio: "ignore", windowsHide: true });
    } catch {
      resolve(false);
      return;
    }
    const finish = (ok: boolean) => {
      clearTimeout(timer);
      resolve(ok);
    };
    const timer = setTimeout(() => {
      try { cleanup.kill(); } catch {}
      finish(false);
    }, 10_000);
    cleanup.once("error", () => finish(false));
    cleanup.once("close", (code) => finish(code === 0));
  });
}

export async function openAcpSession(opts: {
  cwd: string;
  authMode: AntigravityAuthMode;
  apiKey: string;
  onLog?: (line: string) => void;
  timeoutMs?: number;
  signal?: AbortSignal;
  retainFailedContext?: boolean;
}): Promise<AcpSessionHandle> {
  const exe = findAgyExecutable();
  if (!exe) throw new Error("Antigravity CLI (agy) was not found on PATH.");
  const envSetup = buildAcpEnv(opts.authMode, opts.apiKey);
  const args = ["acp", "--disable-telemetry", "--sandbox", "--include-default-customizations=false", ...envSetup.extraArgs];
  const proc = spawnBin(exe, args, {
    cwd: opts.cwd,
    env: envSetup.env,
    stdio: ["pipe", "pipe", "pipe"],
    windowsHide: true,
  });

  let seq = 0;
  let closed = false;
  let closePromise: Promise<void> | undefined;
  let sessionId: string | undefined;
  let permHandler: ((req: Record<string, unknown>) => string | null) | null = null;
  const pending = new Map<number, {
    resolve: (v: Record<string, unknown>) => void;
    reject: (e: Error) => void;
    timer: ReturnType<typeof setTimeout>;
  }>();
  let activeUpdate: ((u: Record<string, unknown>) => void) | null = null;

  const emit = (msg: string) => {
    if (!opts.onLog) return;
    for (const part of sanitizeLogLine(msg).split("\n")) {
      opts.onLog(`IMPLEMENTATION_CLI Antigravity: ${part}`);
    }
  };

  const send = (payload: Record<string, unknown>) => {
    if (!proc.stdin || proc.stdin.destroyed) return;
    proc.stdin.write(JSON.stringify({ jsonrpc: "2.0", ...payload }) + "\n");
  };

  const failAll = (err: Error) => {
    for (const [id, p] of pending) {
      clearTimeout(p.timer);
      pending.delete(id);
      p.reject(err);
    }
  };

  const rlOut = createInterface({ input: proc.stdout! });
  rlOut.on("line", (line) => {
    let msg: JsonRpcMessage;
    try {
      const parsed = JSON.parse(line);
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("not obj");
      msg = parsed as JsonRpcMessage;
    } catch {
      emit(line);
      return;
    }
    if (opts.onLog) {
      let entry: Record<string, unknown>;
      if (msg.method === "session/update") entry = ((msg.params?.update ?? {}) as Record<string, unknown>);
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
          const option = permHandler ? permHandler(msg.params ?? {}) : null;
          const outcome = option ? { outcome: "selected", optionId: option } : { outcome: "cancelled" };
          send({ id: msg.id, result: { outcome } });
          emit(`tool permission · ${option ? "allow once" : "denied"}`);
        } else {
          send({ id: msg.id, error: { code: -32601, message: "Client tool unavailable." } });
        }
      } else if (msg.method === "session/update" && activeUpdate && msg.params?.update) {
        try {
          activeUpdate(msg.params.update as Record<string, unknown>);
        } catch (err) {
          failAll(err instanceof Error ? err : new Error(String(err)));
        }
      }
    } else if (msg.id !== undefined && pending.has(msg.id)) {
      const p = pending.get(msg.id)!;
      clearTimeout(p.timer);
      pending.delete(msg.id);
      if (msg.error) {
        const detail = String(msg.error.message || "ACP request failed.");
        if (detail.toLowerCase().includes("auth") || detail.toLowerCase().includes("api key")) {
          p.reject(new Error(
            opts.authMode === "oauth"
              ? "Sign in to Antigravity with your Google account (click Authenticate)."
              : "Antigravity API key authentication failed. Check ANTIGRAVITY_API_KEY in .env and restart the server.",
          ));
        } else {
          p.reject(new Error(`Antigravity rejected request: ${detail.slice(0, 240)}`));
        }
      } else {
        p.resolve((msg.result ?? {}) as Record<string, unknown>);
      }
    }
  });

  const rlErr = createInterface({ input: proc.stderr! });
  rlErr.on("line", (line) => {
    if (line.trim()) emit("stderr · " + line);
  });

  proc.on("error", (err) => failAll(err));
  proc.on("exit", () => {
    if (!closed) failAll(new Error("Antigravity CLI exited before completing the request."));
  });

  const closeSession = async (outcome?: "output-saved") => {
    closed = true;
    opts.signal?.removeEventListener("abort", onAbort);
    failAll(new Error("Antigravity session closed."));
    try { proc.stdin?.end(); } catch {}
    if (proc.exitCode === null && proc.signalCode === null) {
      await new Promise<void>((resolveExit) => {
        const done = () => {
          clearTimeout(killTimer);
          clearTimeout(timer);
          proc.off("exit", done);
          resolveExit();
        };
        const timer = setTimeout(done, 4_000);
        const killTimer = setTimeout(() => {
          try { proc.kill(); } catch { done(); }
        }, 500);
        proc.once("exit", done);
      });
    }
    rlOut.close();
    rlErr.close();
    try {
      if (outcome === "output-saved" && sessionId && opts.authMode === "oauth") {
        const stopped = proc.exitCode !== null || proc.signalCode !== null;
        if (!stopped || !await discardAcpConversation(exe, sessionId, opts.cwd, envSetup.env)) {
          emit("could not clear this repair's saved conversation");
        }
      }
    } finally {
      // API-key repairs keep their isolated profile until output is saved.
      if (outcome === "output-saved" || !opts.retainFailedContext) envSetup.cleanup();
    }
  };
  const close = (outcome?: "output-saved") => closePromise ??= closeSession(outcome);
  const onAbort = () => { void close(); };

  if (opts.signal) {
    if (opts.signal.aborted) {
      await close();
      throw new Error("Operation cancelled.");
    }
    opts.signal.addEventListener("abort", onAbort, { once: true });
  }

  const call = (method: string, params: Record<string, unknown>, onUpdate?: (u: Record<string, unknown>) => void, timeoutMs = opts.timeoutMs ?? 30_000) => {
    if (closed) return Promise.reject(new Error("Antigravity session closed."));
    seq += 1;
    const id = seq;
    emit("request · " + method);
    if (onUpdate) activeUpdate = onUpdate;
    return new Promise<Record<string, unknown>>((resolveFn, rejectFn) => {
      const timer = setTimeout(() => {
        pending.delete(id);
        rejectFn(new Error(`Antigravity timed out during ${method}.`));
      }, timeoutMs);
      pending.set(id, {
        resolve: (v) => { if (onUpdate) activeUpdate = null; resolveFn(v); },
        reject: (e) => { if (onUpdate) activeUpdate = null; rejectFn(e); },
        timer,
      });
      send({ id, method, params });
    });
  };

  try {
    const info = await call("initialize", { protocolVersion: 1, clientCapabilities: {} });
    const session = await call("session/new", { cwd: opts.cwd, mcpServers: [] });
    if (typeof session.sessionId === "string") sessionId = session.sessionId;
    return {
      session,
      info,
      geminiDir: envSetup.geminiDir,
      call,
      setPermission: (fn) => { permHandler = fn; },
      close,
      proc,
    };
  } catch (err) {
    await close();
    throw err;
  }
}

interface RawOption {
  id?: string;
  category?: string;
  type?: string;
  currentValue?: string;
  options?: Array<{ value?: string; name?: string; options?: Array<{ value?: string; name?: string }> }>;
}

function modelsIn(session: Record<string, unknown>): { models: { id: string; name: string; default: boolean }[]; configId: string | null } {
  const opts = (session.configOptions as RawOption[] | undefined) ?? [];
  for (const opt of opts) {
    if (opt.category !== "model" || opt.type !== "select") continue;
    const flat: Array<{ value?: string; name?: string }> = [];
    for (const entry of opt.options ?? []) {
      if (Array.isArray(entry.options)) flat.push(...entry.options);
      else flat.push(entry);
    }
    return {
      models: flat
        .filter((i): i is { value: string; name: string } => Boolean(i.value && i.name))
        .map((i) => ({ id: i.value, name: i.name, default: i.value === opt.currentValue })),
      configId: opt.id ?? null,
    };
  }
  const choices = (session.models as { currentModelId?: string; availableModels?: Array<{ modelId: string; name: string }> } | undefined) ?? {};
  return {
    models: (choices.availableModels ?? []).map((i) => ({
      id: i.modelId, name: i.name, default: i.modelId === choices.currentModelId,
    })),
    configId: null,
  };
}

function effortOption(config: Record<string, unknown> | undefined): RawOption | null {
  const opts = (config?.configOptions as RawOption[] | undefined) ?? [];
  return opts.find((o) => o.category === "thought_level" && o.type === "select") ?? null;
}

async function selectModel(handle: AcpSessionHandle, sessionId: string, model: string, configId: string | null) {
  if (configId) return handle.call("session/set_config_option", { sessionId, configId, value: model });
  return handle.call("session/set_model", { sessionId, modelId: model });
}

async function setSessionMode(handle: AcpSessionHandle, session: Record<string, unknown>, mode: string) {
  const sessionId = String(session.sessionId ?? "");
  const opts = (session.configOptions as RawOption[] | undefined) ?? [];
  for (const opt of opts) {
    if (opt.category === "mode" && (opt.options ?? []).some((i) => i.value === mode)) {
      const updated = await handle.call("session/set_config_option", { sessionId, configId: opt.id, value: mode });
      const ok = ((updated.configOptions as RawOption[] | undefined) ?? []).some((i) => i.id === opt.id && i.currentValue === mode);
      if (!ok) throw new Error(`Antigravity did not apply session mode: ${mode}.`);
      return;
    }
  }
  const modes = (session.modes as { availableModes?: Array<{ id: string }> } | undefined) ?? {};
  if ((modes.availableModes ?? []).some((i) => i.id === mode)) {
    await handle.call("session/set_mode", { sessionId, modeId: mode });
    return;
  }
  throw new Error(`Antigravity does not offer session mode: ${mode}.`);
}

export async function readAntigravityModels(authMode: AntigravityAuthMode, apiKey: string): Promise<AntigravityModel[]> {
  const dir = mkdtempSync(join(tmpdir(), "aip-agy-models-"));
  try {
    const handle = await openAcpSession({ cwd: dir, authMode, apiKey, timeoutMs: 30_000 });
    try {
      const sessionId = String(handle.session.sessionId ?? "");
      const { models, configId } = modelsIn(handle.session);
      const catalog: AntigravityModel[] = [];
      for (const m of models) {
        const cfg = m.default ? handle.session : await selectModel(handle, sessionId, m.id, configId);
        const eff = effortOption(cfg);
        catalog.push({
          id: m.id,
          name: m.name,
          default: m.default,
          efforts: (eff?.options ?? []).map((o) => o.value).filter((v): v is string => Boolean(v)),
          defaultEffort: eff?.currentValue ?? null,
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
  const exe = findAgyExecutable();
  if (!exe) return { error: "Antigravity CLI not found.", updatedAt: Date.now() };
  let envSetup: AcpEnvSetup;
  try {
    envSetup = buildAcpEnv("oauth", "");
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Antigravity usage unavailable.", updatedAt: Date.now() };
  }
  try {
    const res = spawnBinSync(exe, ["usage", "--json"], {
      env: envSetup.env, encoding: "utf8", timeout: 20_000, windowsHide: true,
    });
    if (res.status !== 0 || !res.stdout) return { error: "Antigravity usage is temporarily unavailable.", updatedAt: Date.now() };
    const parsed = JSON.parse(res.stdout.replace(/^\uFEFF/, "")) as {
      status?: string;
      command?: { name?: string; data?: { groups?: Array<{ name: string; description?: string; buckets?: Array<{ name?: string; window?: string; remaining_fraction?: number; reset_time?: string }> }> } };
    };
    if (parsed.status !== "SUCCESS" || parsed.command?.name !== "usage") {
      return { error: "Antigravity did not return a usage report.", updatedAt: Date.now() };
    }
    const groups: AntigravityQuotaGroup[] = (parsed.command.data?.groups ?? []).map((g) => ({
      name: g.name,
      description: g.description ?? null,
      windows: (g.buckets ?? []).map((b) => {
        const f = b.remaining_fraction;
        let resetsAt: string | null = null;
        if (typeof b.reset_time === "string") {
          const d = new Date(b.reset_time);
          if (Number.isFinite(d.getTime()) && d.getTime() > 0) resetsAt = d.toISOString();
        }
        return {
          name: b.name || b.window || "Remaining",
          remaining: typeof f === "number" && f >= 0 && f <= 1 ? f * 100 : null,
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

const WRITE_PROBE_PY = `from pathlib import Path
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
  const full = join(folder, name);
  try {
    const lst = lstatSync(full);
    if (!lst.isFile() || lst.isSymbolicLink()) return null;
    const expected = join(realpathSync(folder), name);
    const actual = realpathSync(full);
    if (process.platform === "win32" ? actual.toLowerCase() !== expected.toLowerCase() : actual !== expected) return null;
    return full;
  } catch {
    return null;
  }
}

function pythonScriptCommand(pythonExe: string, scriptPath: string): string {
  const py = realpathSync(pythonExe);
  if (process.platform === "win32") {
    const pyArg = py.includes(" ") ? `& '${py.replace(/'/g, "''")}'` : py;
    const scArg = `'${scriptPath.replace(/'/g, "''")}'`;
    return `${pyArg} ${scArg}`;
  }
  const q = (s: string) => `'${s.replace(/'/g, "'\\''")}'`;
  return `${q(py)} ${q(scriptPath)}`;
}

function findNativeScratch(sessionId: string, customGeminiDir: string | null): string {
  if (!UUID_RE.test(sessionId)) throw new Error("Antigravity did not return a valid session ID.");
  const roots = customGeminiDir
    ? [join(customGeminiDir, "antigravity-cli", "brain", sessionId)]
    : [join(homedir(), ".gemini", "antigravity-cli", "brain", sessionId)];
  for (const sessionBrain of roots) {
    const scratch = join(sessionBrain, "scratch");
    if (existsSync(scratch) && statSync(scratch).isDirectory()) return realpathSync(scratch);
    if (existsSync(sessionBrain) && statSync(sessionBrain).isDirectory()) {
      mkdirSync(scratch, { recursive: true });
      return realpathSync(scratch);
    }
  }
  throw new Error("Antigravity did not expose its native sandbox scratch directory.");
}

const SHELL_UNSAFE_RE = /[;|`<>\r\n]|\$\(|&&/;

function tokenizeCommand(cmd: string): string[] | null {
  let s = cmd.trim();
  if (!s || SHELL_UNSAFE_RE.test(s)) return null;
  if (s.startsWith("& ")) s = s.slice(2).trim();
  const tokens: string[] = [];
  let i = 0;
  while (i < s.length) {
    while (i < s.length && /\s/.test(s[i])) i++;
    if (i >= s.length) break;
    let tok = "";
    const q = s[i];
    if (q === "'" || q === '"') {
      i++;
      while (i < s.length) {
        if (q === "'" && s[i] === "'" && s[i + 1] === "'") {
          tok += "'";
          i += 2;
          continue;
        }
        if (s[i] === q) {
          i++;
          break;
        }
        tok += s[i++];
      }
    } else {
      while (i < s.length && !/\s/.test(s[i])) tok += s[i++];
    }
    tokens.push(tok);
  }
  return tokens;
}

function normPath(p: string): string {
  const n = resolve(p);
  return process.platform === "win32" ? n.toLowerCase() : n;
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
  const tokens = tokenizeCommand(requested);
  if (!tokens || tokens.length !== 2) return false;
  const [exeTok, scriptTok] = tokens;
  const lowerExe = exeTok.toLowerCase();
  const scriptFile = regularJobFile(folder, scriptName);
  if (!scriptFile) return false;
  let expectedPy: string;
  let expectedScript: string;
  try {
    expectedPy = normPath(realpathSync(pythonExe));
    expectedScript = normPath(realpathSync(scriptFile));
  } catch {
    return false;
  }
  const exeOk = lowerExe === "python" || lowerExe === "python.exe" || lowerExe === "python3"
    || normPath(exeTok) === expectedPy;
  if (!exeOk) return false;
  const candidates = [scriptTok, join(folder, scriptTok), ...(cwd ? [join(cwd, scriptTok)] : [])];
  return candidates.some((c) => {
    try {
      return existsSync(c) && normPath(realpathSync(c)) === expectedScript;
    } catch {
      return false;
    }
  });
}

function extractCommandLine(event: Record<string, unknown>, tool?: Record<string, unknown>): { cmd: string; raw: Record<string, unknown> } {
  const raw: Record<string, unknown> = {
    ...((event.args ?? {}) as Record<string, unknown>),
    ...((event.rawInput ?? {}) as Record<string, unknown>),
    ...((tool?.args ?? {}) as Record<string, unknown>),
    ...((tool?.rawInput ?? {}) as Record<string, unknown>),
  };
  const requested = raw.CommandLine ?? raw.command ?? raw.commandLine ?? tool?.title ?? event.title ?? "";
  return { cmd: typeof requested === "string" ? requested.trim() : "", raw };
}

function editorPermission(
  folder: string,
  expectedCommand: string,
  pythonExe: string,
  updates: Map<string, Record<string, unknown>>,
  request: Record<string, unknown>,
  scriptName: string,
  initialDir: string,
): string | null {
  const tool = (request.toolCall ?? {}) as Record<string, unknown>;
  const event = updates.get(String(tool.toolCallId ?? "")) ?? {};
  const kind = tool.kind ?? event.kind;
  const name = event.name ?? "run_command";
  if (kind !== "execute" || name !== "run_command") return null;

  for (const item of [request, tool, event]) {
    const meta = (item._meta ?? {}) as Record<string, unknown>;
    const native = (meta.antigravity ?? {}) as Record<string, unknown>;
    const review = (native.autoReview ?? {}) as Record<string, unknown>;
    const trigger = ((review.trigger ?? {}) as Record<string, unknown>).type;
    if (trigger !== undefined && trigger !== null && trigger !== "default_fallback") return null;
  }

  const { cmd: requested, raw } = extractCommandLine(event, tool);
  let reqCwd: string | undefined;
  const allowedCwds = new Set([".", folder, folder.replace(/\\/g, "/"), initialDir, initialDir.replace(/\\/g, "/")]);
  for (const key of ["Cwd", "cwd", "WorkDir", "WorkingDirectory", "workingDirectory", "Directory"]) {
    if (raw[key]) {
      const val = String(raw[key]);
      if (!allowedCwds.has(val)) return null;
      reqCwd = val === "." ? initialDir : val;
    }
  }
  for (const key of ["Unsandboxed", "unsandboxed", "BypassSandbox", "bypassSandbox"]) {
    if (raw[key]) return null;
  }
  if (!regularJobFile(folder, scriptName)) return null;
  if (!requested || !matchesPythonScript(requested, expectedCommand, pythonExe, folder, scriptName, reqCwd)) return null;

  const options = (request.options as Array<{ kind?: string; name?: string; optionId?: string }> | undefined) ?? [];
  for (const opt of options) {
    const label = String(opt.name ?? "").toLowerCase();
    if (opt.kind === "allow_once" && !["bypass", "unsandbox", "outside"].some((w) => label.includes(w))) {
      return opt.optionId ?? null;
    }
  }
  return null;
}

export interface RunAntigravityRemovalOpts {
  sourcePath: string;
  kind: WatermarkMediaKind;
  outputPath: string;
  authMode: AntigravityAuthMode;
  apiKey: string;
  model: string;
  effort: string | null;
  referenceImages: { path: string; mime: string }[];
  frameSize: { width: number; height: number } | null;
  deadlineMs: number;
  signal: AbortSignal;
  onPhase: (phase: string) => void;
  onLog: (line: string) => void;
  onOutputReady?: () => void;
  validateOutput: (candidatePath: string) => boolean;
}

export interface AntigravityRemovalResult {
  agentSummary?: string;
  repairScript?: string;
  sourceExt?: string;
  candidateName?: string;
}

function normalizeCapturedRepairScript(raw: string, stagingDir: string, localSourcePath: string, sourceFileName: string): string {
  let out = raw;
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
export async function runAntigravityRemoval(opts: RunAntigravityRemovalOpts): Promise<AntigravityRemovalResult | void> {
  const pythonExe = findPythonExecutable();
  if (!pythonExe) throw new Error("Python was not found on PATH.");

  const initialDir = realpathSync(mkdtempSync(join(tmpdir(), "aip-wm-agy-")));
  let handle: AcpSessionHandle | null = null;
  let staging: string | null = null;
  let outcome: "output-saved" | undefined;
  try {
    handle = await openAcpSession({
      cwd: initialDir,
      authMode: opts.authMode,
      apiKey: opts.apiKey,
      onLog: opts.onLog,
      timeoutMs: 30_000,
      signal: opts.signal,
      retainFailedContext: true,
    });
    const sessionId = String(handle.session.sessionId ?? "");
    const scratch = findNativeScratch(sessionId, handle.geminiDir);
    staging = realpathSync(mkdtempSync(join(scratch, "studio-render-")));
    opts.onPhase("Staging the render in the Antigravity session scratch directory");
    opts.onLog("PHASE Staging the render in the Antigravity session scratch directory");

    const ext = extname(opts.sourcePath).toLowerCase() || (opts.kind === "video" ? ".mp4" : ".png");
    const candidateName = opts.kind === "video" ? "candidate.mp4" : `candidate${ext}`;
    const partialName = opts.kind === "video" ? "candidate.partial.mp4" : `candidate.partial${ext}`;
    const localSource = join(staging, "source" + ext);
    copyFileSync(opts.sourcePath, localSource);
    for (const ref of opts.referenceImages) {
      copyFileSync(ref.path, join(staging, basename(ref.path)));
    }

    const probeScript = join(staging, "studio_write_probe.py");
    writeFileSync(probeScript, WRITE_PROBE_PY, "utf8");
    const probeCommand = pythonScriptCommand(pythonExe, probeScript);
    const repairCommand = pythonScriptCommand(pythonExe, join(staging, "repair.py"));

    const remainingSec = opts.deadlineMs ? Math.max(0, Math.floor((opts.deadlineMs - Date.now()) / 1000)) : 0;
    const timeGuidance = remainingSec ? `The job has about ${remainingSec} seconds left. ` : "";
    const dimNote = opts.frameSize ? `The source dimensions are ${opts.frameSize.width}x${opts.frameSize.height}. ` : "";

    const prompt = opts.kind === "video"
      ? (
        `Use your native session scratch workspace at ${staging}. Create a real MP4 there. ` +
        `Before analyzing the video, run exactly ${probeCommand}. ` +
        `Wait for it to finish. It is a read/write test for Python and FFmpeg. Stop if it fails; do not edit the probe or its marker. ` +
        timeGuidance + dimNote +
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
      )
      : (
        `Use your native session scratch workspace at ${staging}. Create a clean repaired image there. ` +
        `Before analyzing the image, run exactly ${probeCommand}. ` +
        `Wait for it to finish. It is a read/write test for Python and FFmpeg. Stop if it fails; do not edit the probe or its marker. ` +
        timeGuidance + dimNote +
        `The required deliverable is the repaired image with all visible watermarks/logos/text overlays cleanly removed. ` +
        `Work directly in this session. Do not delegate to other agents or run orchestration workflows. ` +
        `Inspect the attached image carefully to locate every visible watermark and choose the cleanest repair in one short analysis pass. ` +
        `The untouched working input is ${localSource}. Create ${join(staging, "repair.py")}, then run exactly ${repairCommand}. ` +
        `Only the probe and repair commands are approved by the client. ` +
        `At the start of repair.py, change the Python working directory to the directory containing that script. ` +
        `Keep all inputs, temporary files, and output inside this workspace. Do not install packages or request to bypass the sandbox. ` +
        `Use FFmpeg and available local Python libraries (e.g. numpy + ffmpeg raw RGB pipe, delogo, blur/patch blending, or reverse-alpha unblending for translucent logos). ` +
        `Preserve exact image dimensions, aspect ratio, colors, and surrounding detail. Render to ${partialName}, verify dimensions, then atomically rename to ${candidateName}. ` +
        `Finish as soon as ${candidateName} exists.`
      );

    const content: Array<Record<string, unknown>> = [{ type: "text", text: prompt }];
    for (const ref of opts.referenceImages) {
      const data = readFileSync(ref.path).toString("base64");
      content.push({ type: "image", mimeType: ref.mime, data });
    }

    const updates = new Map<string, Record<string, unknown>>();
    const agentText: string[] = [];
    let probeCompleted = false;

    const probeReady = () => {
      const marker = regularJobFile(staging!, "studio-write-ready");
      return Boolean(marker && statSync(marker).size === 5 && readFileSync(marker, "utf8") === "ready");
    };

    const syncProbeDone = () => {
      if (!probeCompleted && probeReady()) {
        probeCompleted = true;
        opts.onLog("IMPLEMENTATION_CLI Antigravity: Python and FFmpeg sandbox write probe passed");
        opts.onPhase("Workspace ready · analyzing watermark");
      }
      return probeCompleted;
    };

    handle.setPermission((request) => {
      syncProbeDone();
      const probeFile = regularJobFile(staging!, "studio_write_probe.py");
      if (probeFile && readFileSync(probeFile, "utf8") === WRITE_PROBE_PY) {
        const ok = editorPermission(staging!, probeCommand, pythonExe, updates, request, "studio_write_probe.py", initialDir);
        if (ok) return ok;
      }
      if (!syncProbeDone()) return null;
      return editorPermission(staging!, repairCommand, pythonExe, updates, request, "repair.py", initialDir);
    });

    await setSessionMode(handle, handle.session, "accept-edits");
    opts.onLog("IMPLEMENTATION_CLI Antigravity: mode · accept-edits");

    const { models, configId } = modelsIn(handle.session);
    const chosenModel = opts.model || models.find((m) => m.default)?.id || models[0]?.id;
    if (!chosenModel || !models.some((m) => m.id === chosenModel)) {
      throw new Error("Selected Antigravity model is not available on this account.");
    }
    const cfg = await selectModel(handle, sessionId, chosenModel, configId);
    opts.onLog(`IMPLEMENTATION_CLI Antigravity: model · ${chosenModel}`);
    if (opts.effort) {
      const eff = effortOption(cfg);
      if (!eff || !(eff.options ?? []).some((o) => o.value === opts.effort)) {
        throw new Error("Selected effort is not offered by this Antigravity model.");
      }
      await handle.call("session/set_config_option", { sessionId, configId: eff.id, value: opts.effort });
      opts.onLog(`IMPLEMENTATION_CLI Antigravity: effort · ${opts.effort}`);
    }

    opts.onPhase(`Antigravity is removing watermark from your ${opts.kind}`);
    opts.onLog(`PHASE Antigravity is editing and rendering the ${opts.kind}`);

    const promptTimeoutMs = opts.deadlineMs ? Math.max(1, opts.deadlineMs - Date.now()) : 30 * 60_000;
    let rejectedCandidateVersion: string | undefined;
    const findValidatedCandidate = () => {
      const candidate = regularJobFile(staging!, candidateName);
      if (!candidate || !syncProbeDone()) return null;
      const stat = statSync(candidate, { throwIfNoEntry: false });
      if (!stat?.size) return null;
      const version = `${stat.ino}:${stat.ctimeMs}:${stat.mtimeMs}:${stat.size}`;
      if (version === rejectedCandidateVersion) return null;
      if (opts.validateOutput(candidate)) return candidate;
      rejectedCandidateVersion = version;
      return null;
    };

    let outputPoll: ReturnType<typeof setInterval> | undefined;
    const outputReady = new Promise<string>((resolve, reject) => {
      // A finished file may already exist while ACP is still waiting on a tool update.
      outputPoll = setInterval(() => {
        try {
          const candidate = findValidatedCandidate();
          if (candidate) resolve(candidate);
        } catch (error) {
          reject(error);
        }
      }, 500);
    });
    let stopReason: string;
    let validatedCandidate: string | null = null;
    try {
      const turn = handle.call("session/prompt", { sessionId, prompt: content }, (update) => {
        const kind = update.sessionUpdate;
        if (kind === "agent_message_chunk") {
          const blk = (update.content ?? {}) as Record<string, unknown>;
          if (blk.type === "text" && typeof blk.text === "string") agentText.push(blk.text);
        }
        const callId = update.toolCallId ? String(update.toolCallId) : "";
        if ((kind === "tool_call" || kind === "tool_call_update") && callId) {
          const prev = updates.get(callId) ?? {};
          const merged = { ...prev, ...update };
          updates.set(callId, merged);
          const { cmd } = extractCommandLine(merged);
          const st = String(merged.status ?? "");
          const isProbe = Boolean(cmd && matchesPythonScript(cmd, probeCommand, pythonExe, staging!, "studio_write_probe.py", initialDir));
          if (st === "completed" || st === "failed") {
            if (isProbe) {
              if (st !== "completed" || !probeReady()) {
                throw new Error("Antigravity could not write in its sandbox workspace. The repair was not started.");
              }
              syncProbeDone();
            } else {
              syncProbeDone();
            }
          }
        }
      }, promptTimeoutMs);
      const result = await Promise.race([turn, outputReady]);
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
    opts.onLog(`IMPLEMENTATION_CLI Antigravity: turn finished · ${stopReason}`);
    const note = agentText.join("").replace(/\s+/g, " ").trim().slice(0, 260);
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
    opts.signal.throwIfAborted();
    const candidate = validatedCandidate ?? regularJobFile(staging, candidateName);
    if (!candidate || statSync(candidate).size === 0) {
      throw new Error(
        note
          ? `Antigravity did not write ${candidateName} (${stopReason}): ${note}`
          : `Antigravity did not write ${candidateName} (stop reason: ${stopReason}).`,
      );
    }
    if (!validatedCandidate && !opts.validateOutput(candidate)) {
      throw new Error(`The repaired ${opts.kind} did not match the original dimensions or could not be decoded.`);
    }
    mkdirSync(resolve(opts.outputPath, ".."), { recursive: true });
    copyFileSync(candidate, opts.outputPath);
    outcome = "output-saved";
    opts.onOutputReady?.();
    let repairScript: string | undefined;
    try {
      const repairFile = regularJobFile(staging, "repair.py");
      if (repairFile) {
        const rawRepair = readFileSync(repairFile, "utf8");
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
  const matches = line.match(/https:\/\/[^\s\x1b<>"']+/g) ?? [];
  for (const raw of matches) {
    try {
      const u = new URL(raw.replace(/[.,)]+$/, ""));
      if (u.hostname === "accounts.google.com" && u.pathname.length > 1) return u.toString();
    } catch {}
  }
  return null;
}

export function randomId(bytes = 12): string {
  return randomBytes(bytes).toString("hex");
}
