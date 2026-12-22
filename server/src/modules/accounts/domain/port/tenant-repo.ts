import type { Tenant } from "@/modules/accounts/domain/entity/tenant";

export interface TenantRepo {
  find(id: string): Promise<Tenant | null>;
  /** Every tenant id, in a stable order (background jobs walk them). */
  listIds(): Promise<string[]>;
  /** The user's tenants (personas), oldest first. */
  listForUser(userId: string): Promise<Tenant[]>;
  /** False when the user already has `max` tenants. Counted and written in one statement. */
  create(tenant: Tenant & { userId: string }, max: number): Promise<boolean>;
  rename(id: string, name: string): Promise<void>;
  /**
   * Deletes the user's tenant and remembers it as deleted; sessions and the next login that would open it open `keepId`.
   * False when either is not the user's (any more), so two deletes at once can never leave the user without one.
   */
  remove(id: string, userId: string, keepId: string, now: number): Promise<boolean>;
  /** Deleted tenants whose data may have to be deleted again, oldest first. */
  listDeleted(): Promise<{ id: string; deletedAt: number }[]>;
  forgetDeleted(id: string): Promise<void>;
  /** This tenant and the others of the same user. */
  siblingIds(id: string): Promise<string[]>;
}
