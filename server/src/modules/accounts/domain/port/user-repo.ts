import type { Persona } from "@/modules/accounts/domain/entity/persona";
import type { User } from "@/modules/accounts/domain/entity/user";

export interface UserRepo {
  find(id: string): Promise<User | null>;
  findByEmail(email: string): Promise<User | null>;
  /** Creates the persona (when new) and the user in one transaction. False when the email is already taken. */
  create(user: User, persona: Persona | null): Promise<boolean>;
  /** Counts one failed login atomically; at maxFailures the account is locked until lockUntil and the count restarts. */
  recordFailure(id: string, maxFailures: number, lockUntil: number, now: number): Promise<void>;
  clearFailures(id: string, now: number): Promise<void>;
  /** New password hash; also clears failed logins and the lock. */
  setPassword(id: string, passwordHash: string, now: number): Promise<void>;
  /** The persona the next login opens. */
  setPersona(id: string, personaId: string, now: number): Promise<void>;
  /** False when another user already has this email. */
  setEmail(id: string, email: string, now: number): Promise<boolean>;
}
