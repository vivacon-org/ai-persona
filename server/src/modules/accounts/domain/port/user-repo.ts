import type { Persona } from "@/modules/accounts/domain/entity/persona";
import type { User } from "@/modules/accounts/domain/entity/user";

export interface UserRepo {
  find(id: string): Promise<User | null>;
  findByEmail(email: string): Promise<User | null>;
  /** Creates the persona (when new) and the user in one transaction. False when the email is already taken. */
  create(user: User, persona: Persona | null): Promise<boolean>;
  setPassword(id: string, passwordHash: string, now: number): Promise<void>;
  /** The persona the next login opens. */
  setPersona(id: string, personaId: string, now: number): Promise<void>;
  /** False when another user already has this email. */
  setEmail(id: string, email: string, now: number): Promise<boolean>;
  /**
   * Deletes the user with every login, code and persona, in one transaction. The personas are remembered as deleted, so
   * their data is deleted too (PersonaRepo.listDeleted).
   */
  remove(id: string, now: number): Promise<void>;
}
