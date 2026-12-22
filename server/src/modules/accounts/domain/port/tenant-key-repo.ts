/** Per tenant, the keys to save (encrypted value) or remove (null). */
export type TenantKeyChanges = Readonly<Record<string, Readonly<Record<string, string | null>>>>;

export interface TenantKeyRepo {
  /** Encrypted values by key name. */
  list(tenantId: string): Promise<Record<string, string>>;
  /** Applies every change and bumps keys_version of each tenant once, in one transaction. */
  update(changes: TenantKeyChanges, now: number): Promise<void>;
}
