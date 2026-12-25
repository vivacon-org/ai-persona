import { createHash, randomBytes } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

/** "caller": may order pictures and videos. "extension": may take the jobs and hand in results. */
export type KeyRole = "caller" | "extension";
export type KeyEntry = { name: string; role: KeyRole; hash: string };

const hashOf = (key: string): string => createHash("sha256").update(key).digest("hex");

function isEntry(value: unknown): value is KeyEntry {
  if (typeof value !== "object" || value === null) return false;
  const { name, role, hash } = value as Record<string, unknown>;
  return typeof name === "string" && typeof hash === "string" && (role === "caller" || role === "extension");
}

/** One key per app, so that each can be taken away alone. Only hashes are saved. */
export class KeyStore {
  private readonly file: string;

  constructor(file: string) {
    this.file = file;
  }

  /** Read on every call: a key made or removed on the command line counts at once. */
  list(): KeyEntry[] {
    let text: string;
    try {
      text = readFileSync(this.file, "utf8");
    } catch {
      return [];
    }
    const saved: unknown = JSON.parse(text);
    return Array.isArray(saved) ? saved.filter(isEntry) : [];
  }

  find(key: string): KeyEntry | null {
    // Keys are 256 random bits, so comparing their hashes gives nothing away.
    const hash = hashOf(key);
    return this.list().find((entry) => entry.hash === hash) ?? null;
  }

  /** Makes a key, replacing the one of the same name. It is shown this one time. */
  add(name: string, role: KeyRole): string {
    const key = `fb_${randomBytes(32).toString("base64url")}`;
    this.save([...this.list().filter((entry) => entry.name !== name), { name, role, hash: hashOf(key) }]);
    return key;
  }

  remove(name: string): boolean {
    const entries = this.list();
    const left = entries.filter((entry) => entry.name !== name);
    this.save(left);
    return left.length < entries.length;
  }

  private save(entries: KeyEntry[]): void {
    mkdirSync(dirname(this.file), { recursive: true });
    writeFileSync(this.file, JSON.stringify(entries, null, 2), { mode: 0o600 });
  }
}
