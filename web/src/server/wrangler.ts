import { execFileSync } from "node:child_process";
import { join } from "node:path";
import type { SettingsStore } from "../domain/ports";

// Mac-side tools that talk to Cloudflare through the wrangler command (it uses your wrangler login or CLOUDFLARE_API_TOKEN).

export type D1Target = "local" | "remote";
export const WEB_DIR = join(import.meta.dirname, "../..");
export const D1_NAME = "ai-persona";
export const R2_BUCKET = "ai-persona-media";
/** The target from the command line: --remote (Cloudflare) or --local (wrangler dev on this Mac). */
export function targetFromArgs(args = process.argv): D1Target | null {
  return args.includes("--remote") ? "remote" : args.includes("--local") ? "local" : null;
}

export function wrangler(args: string[], input?: string): string {
  return execFileSync("npx", ["wrangler", ...args], {
    cwd: WEB_DIR, encoding: "utf8", input, stdio: [input === undefined ? "ignore" : "pipe", "pipe", "pipe"], maxBuffer: 64 * 1024 * 1024,
  });
}

/** Runs SQL on D1 and returns the rows of the last statement. */
export function d1(sql: string, target: D1Target): Record<string, any>[] {
  const out = wrangler(["d1", "execute", D1_NAME, `--${target}`, "--json", "--command", sql]);
  const parsed = JSON.parse(out.slice(out.indexOf("[")));
  return parsed.at(-1)?.results ?? [];
}

/** A SQL literal (D1 --command takes no parameters). */
export const lit = (v: unknown) =>
  v === null || v === undefined ? "NULL" : typeof v === "number" || typeof v === "bigint" ? String(v) : `'${String(v).replaceAll("'", "''")}'`;

/** The settings table of the Cloudflare database, used from the Mac (npm run account -- --remote). */
export class WranglerSettings implements SettingsStore {
  constructor(private target: D1Target) {}
  async get(key: string) {
    return (d1(`SELECT value FROM settings WHERE key = ${lit(key)}`, this.target)[0]?.value as string | undefined) ?? null;
  }
  async set(key: string, value: string) {
    d1(`INSERT INTO settings (key, value, updated_at) VALUES (${lit(key)}, ${lit(value)}, ${Date.now()})
      ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`, this.target);
  }
  async delete(key: string) {
    d1(`DELETE FROM settings WHERE key = ${lit(key)}`, this.target);
  }
  async list(prefix: string) {
    const rows = d1(`SELECT key, value FROM settings WHERE substr(key, 1, ${prefix.length}) = ${lit(prefix)}`, this.target);
    return Object.fromEntries(rows.map((r) => [r.key, r.value]));
  }
}

/** True when every migration file is applied to D1 (wrangler keeps them in d1_migrations). */
export function schemaReady(target: D1Target, count: number): boolean {
  try {
    return Number(d1("SELECT COUNT(*) AS n FROM d1_migrations", target)[0]?.n) === count;
  } catch {
    return false;
  }
}
