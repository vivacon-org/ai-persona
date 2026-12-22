/** Which tenants a provider account's webhook events go to. Only accounts proven by an OAuth link are listed. */
export interface WebhookAccountRepo {
  /** Every tenant that linked this account (two customers may manage the same Page). */
  tenantsOf(pluginId: string, accountId: string): Promise<string[]>;
  /** Replaces the tenant's accounts of one plugin. live: the provider accepted the subscription. */
  replace(tenantId: string, pluginId: string, accountIds: readonly string[], live: boolean, now: number): Promise<void>;
  /** Whether any of the tenant's accounts gets events pushed. */
  live(tenantId: string): Promise<boolean>;
}
