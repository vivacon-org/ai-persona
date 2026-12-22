import type { Tenant } from "@/modules/accounts/domain/entity/tenant";

export interface TenantRepo {
  find(id: string): Promise<Tenant | null>;
  /** Every tenant id, in a stable order (background jobs walk them). */
  listIds(): Promise<string[]>;
}
