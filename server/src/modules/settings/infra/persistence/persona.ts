import type { PersonaProvider } from "../../../shared/domain/port/persona-provider";
import type { SettingsRepo } from "../../../shared/domain/port/settings-repo";

export const PERSONA_MAX: 20000 = 20_000;

export function parseName(text: string): string | null {
  for (const raw of text.split(/\r?\n/)) {
    let line: string = raw.replaceAll("*", "").trim();
    if (line.startsWith("- ")) line = line.slice(2);
    if (!line.toLowerCase().startsWith("name:")) continue;
    const name: string = line.slice(5).trim();
    return !name || name.includes("(fill in") ? null : name;
  }
  return null;
}

/** Her profile (name, style, voice, rules), saved in the database and edited in Settings → Persona. Same on the Mac and Cloudflare. */
export class StoredPersona implements PersonaProvider {
  constructor(private settingsRepo: SettingsRepo) {}
  async profile() {
    return (await this.settingsRepo.get("persona.text")) ?? "";
  }
  async characterName() {
    return parseName(await this.profile());
  }
  async save(text: string) {
    if (text.length > PERSONA_MAX) throw new Error(`Too long: max ${PERSONA_MAX} characters`);
    await this.settingsRepo.set("persona.text", text.replace(/\r\n/g, "\n"));
  }
}
