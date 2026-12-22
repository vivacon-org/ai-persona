import type { SettingsRepo } from "@/modules/shared/domain/port/settings-repo";
import type { CharacterRepo } from "@/modules/settings/domain/port/character-repo";
import { PERSONA_LOOK_MAX } from "@/modules/settings/domain/valueobject/key-info";

export const PERSONA_MAX = 20_000;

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

/** Her profile (name, style, voice, rules), saved in the database and edited in Settings → Persona. Same locally and on Cloudflare. */
export class CharacterRepoImpl implements CharacterRepo {
  constructor(private settingsRepo: SettingsRepo) {}
  async profile(): Promise<string> {
    return (await this.settingsRepo.get("persona.text")) ?? "";
  }
  async look(): Promise<string> {
    return (await this.settingsRepo.get("persona.look")) ?? "";
  }
  async characterName(): Promise<string | null> {
    return parseName(await this.profile());
  }
  async save(text: string): Promise<void> {
    if (text.length > PERSONA_MAX) throw new Error(`Too long: max ${PERSONA_MAX} characters`);
    await this.settingsRepo.set("persona.text", text.replace(/\r\n/g, "\n"));
  }
  async saveLook(text: string): Promise<void> {
    if (text.length > PERSONA_LOOK_MAX) throw new Error(`Too long: max ${PERSONA_LOOK_MAX} characters`);
    await this.settingsRepo.set("persona.look", text.replace(/\r\n/g, "\n").trim());
  }
}
