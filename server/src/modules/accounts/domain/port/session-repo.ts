import type { SessionInfo } from "@/modules/accounts/domain/valueobject/session-info";
import type { SessionNew } from "@/modules/accounts/domain/valueobject/session-new";

export interface SessionRepo {
  create(session: SessionNew): Promise<void>;
  /** The session with its user and persona, or null when unknown or expired. */
  find(id: string, now: number): Promise<SessionInfo | null>;
  remove(id: string): Promise<void>;
  /** Logs a user out everywhere, except the session exceptId when given. */
  removeForUser(userId: string, exceptId?: string): Promise<void>;
  pruneExpired(now: number): Promise<void>;
}
