import type { PersonaInfo } from "../../../shared/domain/port/persona-info";
import type { SettingsStore } from "../../../shared/domain/port/settings-store";

export const PERSONA_MAX = 20_000;

export function parseName(text: string): string | null {
  for (const raw of text.split(/\r?\n/)) {
    let line = raw.replaceAll("*", "").trim();
    if (line.startsWith("- ")) line = line.slice(2);
    if (!line.toLowerCase().startsWith("name:")) continue;
    const name = line.slice(5).trim();
    return !name || name.includes("(fill in") ? null : name;
  }
  return null;
}

/** Her profile (name, style, voice, rules), saved in the database and edited in Settings → Persona. Same on the Mac and Cloudflare. */
export class StoredPersona implements PersonaInfo {
  constructor(private settings: SettingsStore) {}
  async profile() {
    return (await this.settings.get("persona.text")) ?? "";
  }
  async characterName() {
    return parseName(await this.profile());
  }
  async save(text: string) {
    if (text.length > PERSONA_MAX) throw new Error(`Too long: max ${PERSONA_MAX} characters`);
    await this.settings.set("persona.text", text.replace(/\r\n/g, "\n"));
  }
}
