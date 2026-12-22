import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import { loadMigrations } from "@/modules/shared/infra/persistence/sqlite-provider";

// Persona isolation, checked on the source: every SQL literal that reads or writes a persona's table names persona_id,
// so no query can reach another persona's rows by forgetting the filter. The few cross-persona statements (hourly
// pruning, the every-minute due-post lookup, the copy to Cloudflare) say so with a /* all personas */ comment.

const SERVER: string = resolve(import.meta.dirname, "../..");
const SRC: string = join(SERVER, "src");
/** Platform tables: they carry persona_id but are read by user, session or token (the accounts module). */
const PLATFORM_TABLES: Set<string> = new Set(["personas", "users", "sessions", "password_resets", "logs"]);

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path: string = join(dir, name);
    return statSync(path).isDirectory() ? walk(path) : path.endsWith(".ts") ? [path] : [];
  });
}

/** Tables with a persona_id column, in the database that all migrations make. */
function personaTables(): string[] {
  const db: DatabaseSync = new DatabaseSync(":memory:");
  for (const sql of loadMigrations()) db.exec(sql);
  return db
    .prepare(
      `SELECT m.name FROM sqlite_master m JOIN pragma_table_info(m.name) c
       WHERE m.type = 'table' AND c.name = 'persona_id' ORDER BY m.name`,
    )
    .all()
    .map((row) => String(row.name))
    .filter((name) => !PLATFORM_TABLES.has(name));
}

/** String and template literals of a file (good enough for SQL: no nested templates in our queries). */
function literals(text: string): string[] {
  return [...text.matchAll(/`(?:[^`\\]|\\.)*`|"(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'/g)].map((m) => m[0]);
}

/** An interpolated constant whose own text filters on persona_id (e.g. a shared WHERE clause). */
function interpolatesPersonaFilter(literal: string, fileText: string): boolean {
  return [...literal.matchAll(/\$\{(\w+)\}/g)].some((m) => {
    const definition: RegExpExecArray | null = new RegExp(`(?:const|let) ${m[1]}\\b[^;]*;`).exec(fileText);
    return Boolean(definition && /\bpersona_id\b/.test(definition[0]));
  });
}

describe("persona isolation in SQL", () => {
  it("finds the persona tables", () => {
    expect(personaTables()).toEqual(
      expect.arrayContaining(["settings", "studio_publications", "trend_posts", "persona_keys"]),
    );
  });

  it("every query on a persona table filters on persona_id (or says it is for all personas)", () => {
    const tables: string[] = personaTables();
    const pattern: RegExp = new RegExp(`\\b(FROM|INTO|UPDATE|JOIN)\\s+(${tables.join("|")})\\b`, "i");
    const offenders: string[] = [];
    for (const path of walk(SRC)) {
      const text: string = readFileSync(path, "utf8");
      for (const literal of literals(text)) {
        if (!pattern.test(literal)) continue;
        if (/\bpersona_id\b/.test(literal) || literal.includes("/* all personas */")) continue;
        if (interpolatesPersonaFilter(literal, text)) continue;
        offenders.push(`${relative(SERVER, path)}: ${literal.slice(0, 120)}`);
      }
    }
    expect(offenders).toEqual([]);
  });
});
