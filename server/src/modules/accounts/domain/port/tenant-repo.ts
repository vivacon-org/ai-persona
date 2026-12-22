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
  /** This tenant and the others of the same user. */
  siblingIds(id: string): Promise<string[]>;
}
