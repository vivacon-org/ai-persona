export interface TenantKeyRepo {
  /** Encrypted values by key name. */
  list(tenantId: string): Promise<Record<string, string>>;
  /** Saves one encrypted value and bumps the tenant's keys_version, in one transaction. */
  set(tenantId: string, name: string, encrypted: string, now: number): Promise<void>;
  /** Removes one value and bumps the tenant's keys_version, in one transaction. */
  remove(tenantId: string, name: string): Promise<void>;
  /** Saves (encrypted value) or removes (null) several keys and bumps keys_version once, in one transaction. */
  update(tenantId: string, changes: Record<string, string | null>, now: number): Promise<void>;
}
