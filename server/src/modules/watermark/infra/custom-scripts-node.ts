import type { WatermarkScriptVersion } from "../domain/valueobject/watermark-script-version";
import type { AddWatermarkScriptVersionInput } from "./model/add-watermark-script-version-input";
import type { RegisterExportedScriptInput } from "./model/register-exported-script-input";
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import {
  CUSTOM_WATERMARK_SCRIPTS,
  defaultLogCollapsesFor,
  watermarkScriptVersions,
  type CustomWatermarkLogStep,
  type CustomWatermarkScript,
} from "../domain/custom-scripts";

const SCRIPTS_PATH = "server/src/modules/watermark/scripts";

export const DEFAULT_REPO_ROOT = resolve(import.meta.dirname, "../../../../..");

export function getScriptsDir(repoRoot = DEFAULT_REPO_ROOT): string {
  return join(repoRoot, SCRIPTS_PATH);
}

export function getScriptsManifestPath(repoRoot = DEFAULT_REPO_ROOT): string {
  return join(getScriptsDir(repoRoot), "watermark-scripts.json");
}

export function resolveScriptAbsolutePath(scriptFile: string, repoRoot = DEFAULT_REPO_ROOT): string | null {
  const scriptsRoot = resolve(getScriptsDir(repoRoot));
  const full = resolve(repoRoot, scriptFile);
  const rel = relative(scriptsRoot, full);
  if (!rel || isAbsolute(rel) || rel === ".." || rel.startsWith(`..${sep}`) || !full.endsWith(".mjs")) return null;
  return full;
}

function normalizeVersion(raw: unknown, repoRoot: string): WatermarkScriptVersion | null {
  if (!raw || typeof raw !== "object") return null;
  const { version, scriptFile } = raw as Record<string, unknown>;
  if (typeof version !== "number" || !Number.isSafeInteger(version) || version < 1 || typeof scriptFile !== "string") return null;
  const normalizedPath = scriptFile.trim().replace(/\\/g, "/");
  return resolveScriptAbsolutePath(normalizedPath, repoRoot) ? { version, scriptFile: normalizedPath } : null;
}

function normalizeScriptEntry(raw: unknown, repoRoot: string): CustomWatermarkScript | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;
  const id = typeof obj.id === "string" ? obj.id.trim() : "";
  const name = typeof obj.name === "string" ? obj.name.trim() : "";
  if (!id || !name) return null;
  const versions = new Map<number, WatermarkScriptVersion>();
  for (const rawVersion of Array.isArray(obj.versions) ? obj.versions : []) {
    const version = normalizeVersion(rawVersion, repoRoot);
    if (version && !versions.has(version.version)) versions.set(version.version, version);
  }
  const legacyVersion = normalizeVersion({ version: obj.version ?? 1, scriptFile: obj.scriptFile }, repoRoot);
  if (legacyVersion && !versions.has(legacyVersion.version)) versions.set(legacyVersion.version, legacyVersion);
  const ordered = [...versions.values()].sort((left, right) => right.version - left.version);
  const latest = ordered[0];
  if (!latest) return null;
  const source = obj.source === "exported" ? "exported" : "builtin";
  const description = typeof obj.description === "string" ? obj.description.trim() : undefined;
  const createdAt = typeof obj.createdAt === "string" ? obj.createdAt : null;
  const updatedAt = typeof obj.updatedAt === "string" ? obj.updatedAt : null;
  const rawSteps = Array.isArray(obj.logCollapses) ? obj.logCollapses : [];
  const logCollapses: CustomWatermarkLogStep[] = rawSteps
    .filter((s): s is { id: string; title: string } =>
      Boolean(s && typeof s === "object" && typeof (s as Record<string, unknown>).id === "string" && typeof (s as Record<string, unknown>).title === "string"),
    )
    .map((s) => ({ id: s.id, title: s.title }));
  return {
    id,
    name,
    ...latest,
    versions: ordered,
    source,
    ...(description ? { description } : {}),
    createdAt,
    ...(updatedAt ? { updatedAt } : {}),
    logCollapses: logCollapses.length ? logCollapses : defaultLogCollapsesFor(name),
  };
}

/** Reads the live static watermark script registry from server/src/modules/watermark/scripts/watermark-scripts.json (falling back to built-in defaults). */
export function listCustomWatermarkScripts(repoRoot = DEFAULT_REPO_ROOT): CustomWatermarkScript[] {
  const manifest = getScriptsManifestPath(repoRoot);
  if (!existsSync(manifest)) {
    return CUSTOM_WATERMARK_SCRIPTS.map((s) => ({ ...s, logCollapses: [...s.logCollapses] }));
  }
  try {
    const parsed = JSON.parse(readFileSync(manifest, "utf8"));
    if (!Array.isArray(parsed)) {
      return CUSTOM_WATERMARK_SCRIPTS.map((s) => ({ ...s, logCollapses: [...s.logCollapses] }));
    }
    const valid: CustomWatermarkScript[] = [];
    const seenIds = new Set<string>();
    for (const item of parsed) {
      const normalized = normalizeScriptEntry(item, repoRoot);
      if (!normalized || seenIds.has(normalized.id)) continue;
      seenIds.add(normalized.id);
      valid.push(normalized);
    }
    if (valid.length) return valid;
  } catch {}
  return CUSTOM_WATERMARK_SCRIPTS.map((s) => ({ ...s, logCollapses: [...s.logCollapses] }));
}

export function getCustomWatermarkScript(
  id: string,
  repoRoot = DEFAULT_REPO_ROOT,
  version?: number,
): CustomWatermarkScript | undefined {
  const script = listCustomWatermarkScripts(repoRoot).find((entry) => entry.id === id);
  if (!script) return undefined;
  const selected = watermarkScriptVersions(script).find((entry) => version === undefined || entry.version === version);
  return selected ? { ...script, ...selected } : undefined;
}

export function nextScriptId(existing: readonly CustomWatermarkScript[]): string {
  let max = 0;
  for (const s of existing) {
    const n = Number.parseInt(s.id, 10);
    if (Number.isFinite(n) && n > max) max = n;
  }
  const next = max + 1;
  return next < 100 ? String(next).padStart(2, "0") : String(next);
}

export function slugifyScriptName(name: string): string {
  const slug = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 36);
  return slug || "watermark";
}

function writeAtomic(filePath: string, content: string): void {
  mkdirSync(dirname(filePath), { recursive: true });
  const tmp = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  try {
    writeFileSync(tmp, content, "utf8");
    renameSync(tmp, filePath);
  } finally {
    rmSync(tmp, { force: true });
  }
}


/**
 * Writes a newly generated standalone static watermark removal script under server/src/modules/watermark/scripts/
 * and atomically appends it to server/src/modules/watermark/scripts/watermark-scripts.json.
 */
export function registerExportedWatermarkScript(
  input: RegisterExportedScriptInput,
  repoRoot = DEFAULT_REPO_ROOT,
): CustomWatermarkScript {
  return updateRegistry(repoRoot, (existing) => {
    const id = nextScriptId(existing);
    const baseName = input.name.trim() || "Watermark";
    const name = existing.some((entry) => entry.name.toLowerCase() === baseName.toLowerCase())
      ? `${baseName} (${id})`
      : baseName;
    const folder = `${id}-${slugifyScriptName(input.preferredSlug || name)}`;
    return publishVersion(repoRoot, folder, 1, input.scriptSource, (version) => {
      const entry: CustomWatermarkScript = {
        id,
        name,
        ...version,
        versions: [version],
        source: "exported",
        description: input.description.trim(),
        createdAt: new Date().toISOString(),
        logCollapses: defaultLogCollapsesFor(name),
      };
      return { entry, scripts: [...existing, entry] };
    });
  });
}

export function addWatermarkScriptVersion(
  input: AddWatermarkScriptVersionInput,
  repoRoot = DEFAULT_REPO_ROOT,
): CustomWatermarkScript {
  return updateRegistry(repoRoot, (existing) => {
    const current = existing.find((entry) => entry.id === input.scriptId);
    if (!current) throw new Error(`Static watermark script ${input.scriptId} was not found.`);
    const previous = watermarkScriptVersions(current);
    const [registeredFolder, filename] = current.scriptFile.slice(SCRIPTS_PATH.length + 1).split("/");
    const folder = registeredFolder && /^[0-9]+-[a-z0-9-]+$/.test(registeredFolder) && filename && /^v\d+\.mjs$/.test(filename)
      ? registeredFolder
      : `${current.id}-${slugifyScriptName(current.name)}`;
    return publishVersion(repoRoot, folder, (current.version ?? 1) + 1, input.scriptSource, (version) => {
      const description = input.description?.trim().replace(/\bscript v\d+\b/i, `script v${version.version}`);
      const entry: CustomWatermarkScript = {
        ...current,
        ...version,
        versions: [version, ...previous],
        ...(description ? { description } : {}),
        updatedAt: new Date().toISOString(),
      };
      return { entry, scripts: existing.map((script) => script.id === current.id ? entry : script) };
    });
  });
}

function updateRegistry<T>(repoRoot: string, update: (scripts: CustomWatermarkScript[]) => T): T {
  const lockPath = `${getScriptsManifestPath(repoRoot)}.lock`;
  mkdirSync(getScriptsDir(repoRoot), { recursive: true });
  const lock = openSync(lockPath, "wx");
  try {
    return update(listCustomWatermarkScripts(repoRoot));
  } finally {
    closeSync(lock);
    rmSync(lockPath);
  }
}

function publishVersion(
  repoRoot: string,
  folder: string,
  initialVersion: number,
  scriptSource: string,
  update: (version: WatermarkScriptVersion) => { entry: CustomWatermarkScript; scripts: CustomWatermarkScript[] },
): CustomWatermarkScript {
  if (!/^[0-9]+-[a-z0-9-]+$/.test(folder)) throw new Error("Invalid watermark type folder.");
  let version = initialVersion;
  let scriptFile = `${SCRIPTS_PATH}/${folder}/v${version}.mjs`;
  while (existsSync(join(repoRoot, scriptFile))) {
    version++;
    scriptFile = `${SCRIPTS_PATH}/${folder}/v${version}.mjs`;
  }
  const absolutePath = join(repoRoot, scriptFile);
  mkdirSync(dirname(absolutePath), { recursive: true });
  // The verified source may have been prepared before another job saved a version.
  const source = scriptSource
    .replace(/^( \* (?:Auto-exported )?[Ss]tatic watermark removal script: .+?) \(v\d+\)$/m,
      (_match, title: string) => `${title} (v${version})`)
    .replace(/(const PROFILE = \{\r?\n\s*"version":\s*)\d+/,
      (_match, prefix: string) => `${prefix}${version}`);
  writeFileSync(absolutePath, source, { encoding: "utf8", flag: "wx" });
  try {
    const { entry, scripts } = update({ version, scriptFile });
    writeAtomic(getScriptsManifestPath(repoRoot), JSON.stringify(scripts, null, 2) + "\n");
    return entry;
  } catch (error) {
    rmSync(absolutePath);
    throw error;
  }
}

export function renameRegisteredWatermarkScript(
  scriptId: string,
  rawName: string,
  repoRoot = DEFAULT_REPO_ROOT,
): CustomWatermarkScript {
  const cleanName = rawName.replace(/[\x00-\x1f\x7f]+/g, " ").trim();
  if (!cleanName) {
    throw new Error("Enter a watermark type name.");
  }
  if (cleanName.length > 60) {
    throw new Error("Watermark type name must be 60 characters or fewer.");
  }

  return updateRegistry(repoRoot, (existing) => {
    const current = existing.find((entry) => entry.id === scriptId);
    if (!current) throw new Error(`Static watermark script ${scriptId} was not found.`);
    const duplicate = existing.find((entry) => entry.id !== scriptId && entry.name.toLowerCase() === cleanName.toLowerCase());
    if (duplicate) throw new Error(`A watermark type named "${duplicate.name}" already exists.`);

    const updated: CustomWatermarkScript = {
      ...current,
      name: cleanName,
      updatedAt: new Date().toISOString(),
      logCollapses: current.logCollapses.map((step) =>
        step.id === "detect" ? { ...step, title: `Detect ${cleanName} watermark` } : step,
      ),
    };
    const scripts = existing.map((entry) => entry.id === scriptId ? updated : entry);
    writeAtomic(getScriptsManifestPath(repoRoot), JSON.stringify(scripts, null, 2) + "\n");
    return updated;
  });
}
