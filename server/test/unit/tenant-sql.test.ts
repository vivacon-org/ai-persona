import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { describe, expect, it } from "vitest";

// Tenant isolation, checked on the source: every SQL literal that reads or writes a tenant's table names tenant_id,
// so no query can reach another tenant's rows by forgetting the filter. The few cross-tenant statements (hourly
// pruning, the every-minute due-post lookup, the copy to Cloudflare) say so with a /* all tenants */ comment.

const SERVER: string = resolve(import.meta.dirname, "../..");
const SRC: string = join(SERVER, "src");
/** Platform tables: they carry tenant_id but are read by user, session or token (the accounts module). */
const PLATFORM_TABLES: Set<string> = new Set(["tenants", "users", "sessions", "password_resets", "logs"]);

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path: string = join(dir, name);
    return statSync(path).isDirectory() ? walk(path) : path.endsWith(".ts") ? [path] : [];
  });
}

/** Tables made with a tenant_id column (migration 0024 and later). */
function tenantTables(): string[] {
  const dir: string = join(SERVER, "migrations");
  const sql: string = readdirSync(dir)
    .filter((name) => name.endsWith(".sql") && name >= "0024")
    .map((name) => readFileSync(join(dir, name), "utf8"))
    .join("\n");
  const tables: Set<string> = new Set();
  for (const match of sql.matchAll(/CREATE TABLE (\w+) \(([^;]*?)\);/g)) {
    const name: string = (match[1] ?? "").replace(/_new$/, "");
    if (/\btenant_id\b/.test(match[2] ?? "") && !PLATFORM_TABLES.has(name)) tables.add(name);
  }
  return [...tables].sort();
}

/** String and template literals of a file (good enough for SQL: no nested templates in our queries). */
function literals(text: string): string[] {
  return [...text.matchAll(/`(?:[^`\\]|\\.)*`|"(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'/g)].map((m) => m[0]);
}

/** An interpolated constant whose own text filters on tenant_id (e.g. a shared WHERE clause). */
function interpolatesTenantFilter(literal: string, fileText: string): boolean {
  return [...literal.matchAll(/\$\{(\w+)\}/g)].some((m) => {
    const definition: RegExpExecArray | null = new RegExp(`(?:const|let) ${m[1]}\\b[^;]*;`).exec(fileText);
    return Boolean(definition && /\btenant_id\b/.test(definition[0]));
  });
}

describe("tenant isolation in SQL", () => {
  it("finds the tenant tables", () => {
    expect(tenantTables()).toEqual(
      expect.arrayContaining(["settings", "studio_publications", "trend_posts", "tenant_keys"]),
    );
  });

  it("every query on a tenant table filters on tenant_id (or says it is for all tenants)", () => {
    const tables: string[] = tenantTables();
    const pattern: RegExp = new RegExp(`\\b(FROM|INTO|UPDATE|JOIN)\\s+(${tables.join("|")})\\b`, "i");
    const offenders: string[] = [];
    for (const path of walk(SRC)) {
      const text: string = readFileSync(path, "utf8");
      for (const literal of literals(text)) {
        if (!pattern.test(literal)) continue;
        if (/\btenant_id\b/.test(literal) || literal.includes("/* all tenants */")) continue;
        if (interpolatesTenantFilter(literal, text)) continue;
        offenders.push(`${relative(SERVER, path)}: ${literal.slice(0, 120)}`);
      }
    }
    expect(offenders).toEqual([]);
  });
});
