import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import type { SettingsRepo } from "@/modules/shared/domain/port/settings-repo";

// Mac-side tools that talk to Cloudflare through the wrangler command (it uses your wrangler login or CLOUDFLARE_API_TOKEN).

export type D1Target = "local" | "remote";
const WEB_DIR: string = join(import.meta.dirname, "../../..");
export const D1_NAME = "ai-persona";
const R2_BUCKET = "ai-persona-media";
const KV_BINDING = "MEDIA_KV";

/** Which image store wrangler.jsonc turns on: KV ("kv_namespaces") or R2 ("r2_buckets"). Commented-out lines do not count. */
export function mediaStoreKind(): "kv" | "r2" {
  const live: string = readFileSync(join(import.meta.dirname, "../../wrangler.jsonc"), "utf8")
    .split("\n")
    .filter((line) => !line.trim().startsWith("//"))
    .join("\n");
  return live.includes('"kv_namespaces"') ? "kv" : "r2";
}

/** Copies one image file to the store the Worker uses. */
export function putImage(key: string, path: string, contentType: string, target: D1Target): void {
  if (mediaStoreKind() === "kv")
    wrangler(["kv", "key", "put", key, "--binding", KV_BINDING, "--path", path, `--${target}`]);
  else
    wrangler([
      "r2",
      "object",
      "put",
      `${R2_BUCKET}/${key}`,
      "--file",
      path,
      "--content-type",
      contentType,
      `--${target}`,
    ]);
}
/** The target from the command line: --remote (Cloudflare) or --local (wrangler dev on this Mac). */
export function targetFromArgs(args = process.argv): D1Target | null {
  return args.includes("--remote") ? "remote" : args.includes("--local") ? "local" : null;
}

/**
 * wrangler's own script, found the way Node finds any package (its package.json "bin"), and run with this same Node.
 * Works on Mac, Linux and Windows: no npx (Windows cannot exec npx.cmd without a shell) and no shell (it would mangle
 * the SQL and secrets passed as arguments), and no fixed node_modules layout.
 */
function wranglerScript(): string {
  const require: NodeJS.Require = createRequire(join(WEB_DIR, "server/package.json"));
  const pkgFile: string = require.resolve("wrangler/package.json");
  const { bin }: { bin: string | Record<string, string> } = require(pkgFile) as {
    bin: string | Record<string, string>;
  };
  return join(dirname(pkgFile), typeof bin === "string" ? bin : (bin.wrangler ?? "bin/wrangler.js"));
}

export function wrangler(args: string[], input?: string): string {
  return execFileSync(process.execPath, [wranglerScript(), ...args], {
    cwd: WEB_DIR,
    encoding: "utf8",
    input,
    stdio: [input === undefined ? "ignore" : "pipe", "pipe", "pipe"],
    maxBuffer: 64 * 1024 * 1024,
  });
}

/** Runs SQL on D1 and returns the rows of the last statement. */
import type { SqlRow, SqlValue } from "@/modules/shared/infra/persistence/model/database";

export function d1(sql: string, target: D1Target): SqlRow[] {
  const out: string = wrangler(["d1", "execute", D1_NAME, `--${target}`, "--json", "--command", sql]);
  const parsed: { results?: SqlRow[] }[] = JSON.parse(out.slice(out.indexOf("[")));
  return parsed.at(-1)?.results ?? [];
}

/** A SQL literal (D1 --command takes no parameters). */
export const lit: (value: SqlValue) => string = (value: SqlValue): string =>
  value === null || value === undefined
    ? "NULL"
    : typeof value === "number" || typeof value === "bigint"
      ? String(value)
      : `'${String(value).replaceAll("'", "''")}'`;

/** The settings table of the Cloudflare database, used from the Mac (npm run account -- --remote). */
export class WranglerSettings implements SettingsRepo {
  constructor(private target: D1Target) {}
  async get(key: string): Promise<string | null> {
    return (
      (d1(`SELECT value FROM settings WHERE key = ${lit(key)}`, this.target)[0]?.value as string | undefined) ?? null
    );
  }
  async set(key: string, value: string): Promise<void> {
    d1(
      `INSERT INTO settings (key, value, updated_at) VALUES (${lit(key)}, ${lit(value)}, ${Date.now()})
      ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
      this.target,
    );
  }
  async delete(key: string): Promise<void> {
    d1(`DELETE FROM settings WHERE key = ${lit(key)}`, this.target);
  }
  async list(prefix: string): Promise<Record<string, string>> {
    const rows: SqlRow[] = d1(
      `SELECT key, value FROM settings WHERE substr(key, 1, ${prefix.length}) = ${lit(prefix)}`,
      this.target,
    );
    return Object.fromEntries(rows.map((row) => [row.key, row.value]));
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
