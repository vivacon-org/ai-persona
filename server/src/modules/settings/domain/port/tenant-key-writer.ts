/** Saves the tenant's encrypted API keys (Settings → Connections); saving rebuilds its container. */
export interface TenantKeyWriter {
  /** Several keys in one transaction: a value saves a key, null removes it. */
  update(values: Record<string, string | null>): Promise<void>;
}
