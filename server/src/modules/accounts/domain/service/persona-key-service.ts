import type { Clock } from "@/modules/shared/domain/port/clock";
import type { Log } from "@/modules/shared/domain/port/logger";
import { AuthError } from "@/modules/shared/domain/valueobject/auth-error";
import type { SecretCipher } from "@/modules/accounts/domain/port/secret-cipher";
import type { PersonaKeyRepo } from "@/modules/accounts/domain/port/persona-key-repo";
import type { PersonaRepo } from "@/modules/accounts/domain/port/persona-repo";
import { PERSONA_KEY_MAX, type PersonaKeyDef } from "@/modules/accounts/domain/valueobject/persona-key-def";
import type { PersonaKeyInfo } from "@/modules/accounts/domain/valueobject/persona-key-info";
import type { PersonaKeys } from "@/modules/accounts/domain/valueobject/persona-keys";

/**
 * The persona's own third-party API keys: encrypted at rest, bound to the persona, shown back only as hints. Each persona
 * holds its own copy of a shared key, so reading keys never leaves the persona.
 */
export class PersonaKeyService {
  constructor(
    private personaKeyRepo: PersonaKeyRepo,
    private personaRepo: Pick<PersonaRepo, "siblingIds">,
    private cipher: SecretCipher,
    private clock: Clock,
    private log: Log,
    /** The keys a persona may store (every plugin's credential fields). */
    private defs: readonly PersonaKeyDef[],
  ) {}

  /** Hints for Settings: never the secret itself. */
  async list(personaId: string): Promise<PersonaKeyInfo[]> {
    const values: PersonaKeys = await this.values(personaId);
    return this.defs.map((def) => {
      const value: string = values[def.name] ?? "";
      return {
        name: def.name,
        label: def.label,
        secret: def.secret,
        group: def.group,
        shared: def.shared,
        set: Boolean(value),
        // Short secrets show no tail at all (4 of 12 characters would be a third of the secret).
        hint: !value ? "" : def.secret ? (value.length > 12 ? "…" + value.slice(-4) : "") : value,
      };
    });
  }

  /** Decrypted values for the persona's clients. A value that no longer decrypts (APP_SECRET changed) counts as unset. */
  async values(personaId: string): Promise<PersonaKeys> {
    const stored: Record<string, string> = await this.personaKeyRepo.list(personaId);
    const out: PersonaKeys = {};
    for (const def of this.defs) {
      const encrypted: string | undefined = stored[def.name];
      if (!encrypted) continue;
      try {
        out[def.name] = await this.cipher.decrypt(encrypted, context(personaId, def.name));
      } catch {
        this.log.warn(`API key ${def.name} could not be decrypted: enter it again in Settings`, { persona: personaId });
      }
    }
    return out;
  }

  /**
   * Saves (a value) or removes (null) keys in one transaction, so a reader never sees half of a change. A shared key
   * changes for every persona of the account. Returns the personas that changed.
   */
  async update(personaId: string, values: Readonly<Record<string, string | null>>): Promise<string[]> {
    const entries = Object.entries(values).map(([name, raw]) => ({ def: this.requireDef(name), raw }));
    const siblings: string[] = entries.some(({ def }) => def.shared)
      ? await this.personaRepo.siblingIds(personaId)
      : [];
    const changes: Record<string, Record<string, string | null>> = {};
    for (const { def, raw } of entries)
      for (const target of new Set(def.shared ? [personaId, ...siblings] : [personaId]))
        (changes[target] ??= {})[def.name] = raw === null ? null : await this.encrypt(target, def, raw);
    await this.personaKeyRepo.update(changes, this.clock.now());
    return Object.keys(changes);
  }

  /** Gives a new persona the account's shared keys. */
  async copyShared(fromPersonaId: string, toPersonaId: string): Promise<void> {
    const values: PersonaKeys = await this.values(fromPersonaId);
    const copied: Record<string, string> = {};
    for (const def of this.defs) {
      const value: string | undefined = values[def.name];
      if (def.shared && value) copied[def.name] = await this.encrypt(toPersonaId, def, value);
    }
    if (Object.keys(copied).length) await this.personaKeyRepo.update({ [toPersonaId]: copied }, this.clock.now());
  }

  private async encrypt(personaId: string, def: PersonaKeyDef, raw: string): Promise<string> {
    const value: string = raw.trim();
    if (!value) throw new AuthError("Enter a value, or remove the key", 400);
    if (value.length > PERSONA_KEY_MAX) throw new AuthError(`Too long: ${PERSONA_KEY_MAX} characters at most`, 400);
    if (/[\s\x00-\x1f\x7f]/.test(value)) throw new AuthError("Keys never contain spaces or line breaks", 400);
    return this.cipher.encrypt(value, context(personaId, def.name));
  }

  private requireDef(name: string): PersonaKeyDef {
    const def: PersonaKeyDef | undefined = this.defs.find((item) => item.name === name);
    if (!def) throw new AuthError("Unknown key", 404);
    return def;
  }
}

function context(personaId: string, name: string): string {
  // Part of every saved key's encryption: with other text here no saved key opens any more.
  return `tenant-key:${personaId}:${name}`;
}
