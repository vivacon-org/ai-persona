import type { OverrideWatermarkScriptInput } from "./model/override-watermark-script-input";
import type { RegisterExportedScriptInput } from "./model/register-exported-script-input";
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import {
  CUSTOM_WATERMARK_SCRIPTS,
  defaultLogCollapsesFor,
  type CustomWatermarkLogStep,
  type CustomWatermarkScript,
} from "../domain/custom-scripts";

export const DEFAULT_REPO_ROOT = resolve(import.meta.dirname, "../../../../..");

export function getScriptsDir(repoRoot = DEFAULT_REPO_ROOT): string {
  return join(repoRoot, "server", "src", "modules", "watermark", "scripts");
}

export function getScriptsManifestPath(repoRoot = DEFAULT_REPO_ROOT): string {
  return join(getScriptsDir(repoRoot), "watermark-scripts.json");
}

export function resolveScriptAbsolutePath(scriptFile: string, repoRoot = DEFAULT_REPO_ROOT): string | null {
  const scriptsRoot = resolve(getScriptsDir(repoRoot));
  const full = resolve(repoRoot, scriptFile);
  const rel = relative(scriptsRoot, full);
  if (!rel || rel.startsWith("..") || rel.includes(`..${sep}`)) return null;
  return full;
}

function normalizeScriptEntry(raw: unknown): CustomWatermarkScript | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;
  const id = typeof obj.id === "string" ? obj.id.trim() : "";
  const name = typeof obj.name === "string" ? obj.name.trim() : "";
  const scriptFile = typeof obj.scriptFile === "string" ? obj.scriptFile.trim().replace(/\\/g, "/") : "";
  if (!id || !name || !scriptFile) return null;
  const source = obj.source === "exported" ? "exported" : "builtin";
  const version = typeof obj.version === "number" && Number.isInteger(obj.version) && obj.version >= 1 ? obj.version : undefined;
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
    scriptFile,
    source,
    ...(version !== undefined ? { version } : {}),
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
      const normalized = normalizeScriptEntry(item);
      if (!normalized || seenIds.has(normalized.id)) continue;
      if (!resolveScriptAbsolutePath(normalized.scriptFile, repoRoot)) continue;
      seenIds.add(normalized.id);
      valid.push(normalized);
    }
    if (valid.length) return valid;
  } catch {}
  return CUSTOM_WATERMARK_SCRIPTS.map((s) => ({ ...s, logCollapses: [...s.logCollapses] }));
}

export function getCustomWatermarkScript(id: string, repoRoot = DEFAULT_REPO_ROOT): CustomWatermarkScript | undefined {
  return listCustomWatermarkScripts(repoRoot).find((s) => s.id === id);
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
  writeFileSync(tmp, content, "utf8");
  renameSync(tmp, filePath);
}


/**
 * Writes a newly generated standalone static watermark removal script under server/src/modules/watermark/scripts/
 * and atomically appends it to server/src/modules/watermark/scripts/watermark-scripts.json.
 */
export function registerExportedWatermarkScript(
  input: RegisterExportedScriptInput,
  repoRoot = DEFAULT_REPO_ROOT,
): CustomWatermarkScript {
  const existing = listCustomWatermarkScripts(repoRoot);
  const id = nextScriptId(existing);
  const baseName = input.name.trim() || `Watermark ${id}`;
  const lowerNames = new Set(existing.map((s) => s.name.toLowerCase()));
  let uniqueName = baseName;
  if (lowerNames.has(uniqueName.toLowerCase())) {
    uniqueName = `${baseName} (${id})`;
  }
  const slug = slugifyScriptName(input.preferredSlug || uniqueName);
  const scriptsDir = getScriptsDir(repoRoot);
  mkdirSync(scriptsDir, { recursive: true });

  let filename = `remove-watermark-${id}-${slug}.mjs`;
  let counter = 2;
  while (existsSync(join(scriptsDir, filename))) {
    filename = `remove-watermark-${id}-${slug}-${counter++}.mjs`;
  }
  const scriptFile = `server/src/modules/watermark/scripts/${filename}`;
  const absScriptPath = resolveScriptAbsolutePath(scriptFile, repoRoot);
  if (!absScriptPath) {
    throw new Error(`Refusing to write script outside server/src/modules/watermark/scripts: ${scriptFile}`);
  }

  writeAtomic(absScriptPath, input.scriptSource);

  const entry: CustomWatermarkScript = {
    id,
    name: uniqueName,
    scriptFile,
    source: "exported",
    description: input.description.trim(),
    createdAt: new Date().toISOString(),
    logCollapses: defaultLogCollapsesFor(uniqueName),
  };

  const updated = [...existing, entry];
  writeAtomic(getScriptsManifestPath(repoRoot), JSON.stringify(updated, null, 2) + "\n");
  return entry;
}


/**
 * Replaces an existing registered static watermark script's source file with a newer calibrated version
 * and updates its version + updatedAt metadata in server/src/modules/watermark/scripts/watermark-scripts.json.
 */
export function overrideRegisteredWatermarkScript(
  input: OverrideWatermarkScriptInput,
  repoRoot = DEFAULT_REPO_ROOT,
): CustomWatermarkScript {
  const existing = listCustomWatermarkScripts(repoRoot);
  const idx = existing.findIndex((s) => s.id === input.scriptId);
  if (idx < 0) {
    throw new Error(`Static watermark script ${input.scriptId} was not found.`);
  }
  const current = existing[idx]!;
  const absScriptPath = resolveScriptAbsolutePath(current.scriptFile, repoRoot);
  if (!absScriptPath) {
    throw new Error(`Refusing to overwrite script outside server/src/modules/watermark/scripts: ${current.scriptFile}`);
  }

  writeAtomic(absScriptPath, input.scriptSource);

  const nextVersion = (current.version ?? 1) + 1;
  const updatedEntry: CustomWatermarkScript = {
    ...current,
    version: nextVersion,
    ...(input.description?.trim() ? { description: input.description.trim() } : {}),
    updatedAt: new Date().toISOString(),
  };

  const nextList = [...existing];
  nextList[idx] = updatedEntry;
  writeAtomic(getScriptsManifestPath(repoRoot), JSON.stringify(nextList, null, 2) + "\n");
  return updatedEntry;
}

/**
 * Renames a registered static watermark script in server/src/modules/watermark/scripts/watermark-scripts.json,
 * updates its detect-step label, and (for auto-exported scripts) renames the .mjs file
 * and updates its header/PROFILE name to match.
 */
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

  const existing = listCustomWatermarkScripts(repoRoot);
  const idx = existing.findIndex((s) => s.id === scriptId);
  if (idx < 0) {
    throw new Error(`Static watermark script ${scriptId} was not found.`);
  }
  const duplicate = existing.find((s) => s.id !== scriptId && s.name.toLowerCase() === cleanName.toLowerCase());
  if (duplicate) {
    throw new Error(`A watermark type named "${duplicate.name}" already exists.`);
  }

  const current = existing[idx]!;
  let nextScriptFile = current.scriptFile;

  if (current.source === "exported") {
    const oldAbs = resolveScriptAbsolutePath(current.scriptFile, repoRoot);
    const scriptsDir = getScriptsDir(repoRoot);
    const slug = slugifyScriptName(cleanName);
    let candidateName = `remove-watermark-${current.id}-${slug}.mjs`;
    let candidateRel = `server/src/modules/watermark/scripts/${candidateName}`;
    let counter = 2;
    while (candidateRel !== current.scriptFile && existsSync(join(scriptsDir, candidateName))) {
      candidateName = `remove-watermark-${current.id}-${slug}-${counter++}.mjs`;
      candidateRel = `server/src/modules/watermark/scripts/${candidateName}`;
    }
    const newAbs = resolveScriptAbsolutePath(candidateRel, repoRoot);
    if (oldAbs && newAbs && existsSync(oldAbs)) {
      let src = readFileSync(oldAbs, "utf8");
      const updatedSrc = src
        .replace(/^(\s*\*\s*(?:Auto-exported\s+)?[Ss]tatic watermark removal script:\s*)(.+?)(\s*\(v\d+\))?$/m, `$1${cleanName}$3`)
        .replace(/(const PROFILE = \{\r?\n\s*"version":\s*\d+,\r?\n\s*"name":\s*)"(?:[^"\\]|\\.)*"/, `$1${JSON.stringify(cleanName)}`);
      if (updatedSrc !== src) {
        src = updatedSrc;
        writeAtomic(oldAbs, src);
      }
      if (candidateRel !== current.scriptFile) {
        renameSync(oldAbs, newAbs);
        nextScriptFile = candidateRel;
      }
    }
  }

  const updatedCollapses = current.logCollapses.map((step) =>
    step.id === "detect" ? { ...step, title: `Detect ${cleanName} watermark` } : step,
  );
  const updatedEntry: CustomWatermarkScript = {
    ...current,
    name: cleanName,
    scriptFile: nextScriptFile,
    updatedAt: new Date().toISOString(),
    logCollapses: updatedCollapses.length ? updatedCollapses : defaultLogCollapsesFor(cleanName),
  };

  const nextList = [...existing];
  nextList[idx] = updatedEntry;
  writeAtomic(getScriptsManifestPath(repoRoot), JSON.stringify(nextList, null, 2) + "\n");
  return updatedEntry;
}
