import type { Persona } from "@/modules/accounts/domain/entity/persona";

export interface PersonaRepo {
  find(id: string): Promise<Persona | null>;
  /** Every persona id, in a stable order (background jobs walk them). */
  listIds(): Promise<string[]>;
  /** The user's personas, oldest first. */
  listForUser(userId: string): Promise<Persona[]>;
  /** False when the user already has `max` personas. Counted and written in one statement. */
  create(persona: Persona & { userId: string }, max: number): Promise<boolean>;
  rename(id: string, name: string): Promise<void>;
  /**
   * Deletes the user's persona and remembers it as deleted; sessions and the next login that would open it open `keepId`.
   * False when either is not the user's (any more), so two deletes at once can never leave the user without one.
   */
  remove(id: string, userId: string, keepId: string, now: number): Promise<boolean>;
  /** Deleted personas whose data may have to be deleted again, oldest first. */
  listDeleted(): Promise<{ id: string; deletedAt: number }[]>;
  forgetDeleted(id: string): Promise<void>;
  /** This persona and the others of the same user. */
  siblingIds(id: string): Promise<string[]>;
}
