import { existsSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { contentType } from "@/modules/shared/infra/storage/cloud-media-store";
import { loadConfig } from "@/modules/shared/infra/config/config-node";
import { loadMigrations } from "@/modules/shared/infra/persistence/sqlite-provider";
import type { SqlRow } from "@/modules/shared/infra/persistence/model/database";
import {
  d1,
  D1_NAME,
  lit,
  mediaStoreKind,
  putImage,
  schemaReady,
  targetFromArgs,
  wrangler,
  type D1Target,
} from "./wrangler";
import type { Config } from "@/modules/shared/domain/valueobject/config";
import { LEGACY_PERSONA_ID } from "@/modules/accounts";

// npm run cf:migrate -- --remote   copies the local data to Cloudflare: database rows to D1, Flow images to KV or R2
// (whichever wrangler.jsonc turns on). With KV, images older than 5 days go at the next hourly cleanup unless a post waits for them.
// (--local: to wrangler dev on this Mac, for a test.) Safe to run again: rows are replaced, not doubled.
// Copied for every persona: accounts (same APP_SECRET needed: it peppers passwords and encrypts API keys) and data.
// Not copied: sessions, reset links, login attempts, Meta usage state, the watermark list (its files stay here), and the log. Images: each persona's folder of the media store.

const target: D1Target | null = targetFromArgs();
if (!target) {
  console.log("Say where to: npm run cf:migrate -- --remote (Cloudflare) or -- --local (wrangler dev)");
  process.exit(1);
}
const config: Config = loadConfig();
if (!schemaReady(target, loadMigrations().length)) {
  console.log(
    `The Cloudflare database is missing tables. Run: npx wrangler d1 migrations apply ai-persona --${target}`,
  );
  process.exit(1);
}

const db: DatabaseSync = new DatabaseSync(join(config.dataDir, "app.sqlite"), { readOnly: true });
// Sessions and reset links stay on this computer (everyone logs in again on Cloudflare), and so do its deletions.
const SKIP: Set<string> = new Set([
  "schema_version",
  "d1_migrations",
  "logs",
  "sessions",
  "password_resets",
  "login_challenges",
  "auth_throttles",
  "deleted_personas",
  "watermark_items",
  "watermark_attempts",
]);
const WHERE: Record<string, string> = { settings: " WHERE key NOT LIKE 'state.%'" };
const ACCOUNT_TABLES: Set<string> = new Set(["users", "personas"]);
const tables: string[] = (
  db
    .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name")
    .all() as { name: string }[]
)
  .map((table) => table.name)
  .filter((table) => !SKIP.has(table));

// 1. Database rows, as one SQL file.
const counts: Record<string, number> = {};
const lines: string[] = [];
for (const table of tables) {
  const rows: SqlRow[] = db.prepare(`SELECT * FROM ${table}${WHERE[table] ?? ""}`).all() as SqlRow[];
  counts[table] = rows.length;
  for (const row of rows) {
    const columns: string[] = Object.keys(row);
    const values: string = Object.values(row).map(lit).join(", ");
    // Accounts upsert by id: OR REPLACE would silently delete a cloud user whose email matches (unique index), so an
    // email owned by another cloud account makes the import fail instead.
    lines.push(
      ACCOUNT_TABLES.has(table)
        ? `INSERT INTO ${table} (${columns.join(", ")}) VALUES (${values}) ON CONFLICT(id) DO UPDATE SET ${columns
            .filter((column) => column !== "id")
            .map((column) => `${column} = excluded.${column}`)
            .join(", ")};`
        : `INSERT OR REPLACE INTO ${table} (${columns.join(", ")}) VALUES (${values});`,
    );
  }
}
const sqlFile: string = join(config.dataDir, "cf-import.sql");
writeFileSync(sqlFile, lines.join("\n") + "\n");
try {
  console.log(`Copying ${lines.length} rows from ${tables.length} tables…`);
  wrangler(["d1", "execute", D1_NAME, `--${target}`, "--yes", "--file", sqlFile]);
} finally {
  rmSync(sqlFile, { force: true });
}

// 2. Flow images.
// The same layout as PersonaMediaStore: the owner's files where they always were, other personas' under their own folder.
const keys: string[] = (
  db.prepare("SELECT persona_id, file FROM studio_idea_assets /* all personas */").all() as {
    persona_id: string;
    file: string;
  }[]
).map((row) => {
  if (row.persona_id === LEGACY_PERSONA_ID) return row.file;
  const [top, ...rest] = row.file.split("/");
  return [top, row.persona_id, ...rest].join("/");
});
let copied: number = 0;
const missing: string[] = [];
for (const key of keys) {
  const path: string = join(config.dataDir, "media", key);
  if (!existsSync(path)) {
    missing.push(key);
    continue;
  }
  putImage(key, path, contentType(key), target);
  copied++;
}

// 3. Check: Cloudflare has at least as many rows as the Mac in every table.
let allSynced: boolean = true;
console.log("\nTable              Mac  Cloudflare");
for (const table of tables) {
  const there: number = Number(d1(`SELECT COUNT(*) AS n FROM ${table}${WHERE[table] ?? ""}`, target)[0]?.n ?? 0);
  const expected: number = counts[table] ?? 0;
  if (there < expected) allSynced = false;
  console.log(
    `${table.padEnd(16)} ${String(expected).padStart(5)} ${String(there).padStart(11)}${there < expected ? "  MISSING" : ""}`,
  );
}
console.log(
  `\nImages: ${copied} copied to ${mediaStoreKind().toUpperCase()}${missing.length ? `, ${missing.length} missing on the Mac: ${missing.join(", ")}` : ""}`,
);
console.log(allSynced ? "Done. Next: npm run account -- --" + target : "Some rows did not arrive. Run it again.");
process.exit(allSynced ? 0 : 1);
