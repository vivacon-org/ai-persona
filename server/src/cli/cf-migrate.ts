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

// npm run cf:migrate -- --remote   copies the local data to Cloudflare: database rows to D1, Flow images to KV or R2
// (whichever wrangler.jsonc turns on). With KV, images older than 5 days go at the next hourly cleanup unless a post waits for them.
// (--local: to wrangler dev on this Mac, for a test.) Safe to run again: rows are replaced, not doubled.
// Not copied: the login (run npm run account -- --remote), lockout and Meta usage state, and the log.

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
const SKIP: Set<string> = new Set(["schema_version", "d1_migrations", "logs"]);
const WHERE: Record<string, string> = { settings: " WHERE key NOT LIKE 'auth.%' AND key NOT LIKE 'state.%'" };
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
  for (const row of rows)
    lines.push(
      `INSERT OR REPLACE INTO ${table} (${Object.keys(row).join(", ")}) VALUES (${Object.values(row).map(lit).join(", ")});`,
    );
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
const keys: string[] = (db.prepare("SELECT file FROM studio_idea_assets").all() as { file: string }[]).map(
  (row) => row.file,
);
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
