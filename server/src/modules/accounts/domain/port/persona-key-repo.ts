/** Per persona, the keys to save (encrypted value) or remove (null). */
export type PersonaKeyChanges = Readonly<Record<string, Readonly<Record<string, string | null>>>>;

export interface PersonaKeyRepo {
  /** Encrypted values by key name. */
  list(personaId: string): Promise<Record<string, string>>;
  /** Applies every change and bumps keys_version of each persona once, in one transaction. */
  update(changes: PersonaKeyChanges, now: number): Promise<void>;
}
