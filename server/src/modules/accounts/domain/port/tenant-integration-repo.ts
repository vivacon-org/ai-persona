/** Each tenant's on/off switch per plugin. A plugin without a row is on. */
export interface TenantIntegrationRepo {
  /** Ids of the plugins this tenant turned off. */
  disabled(tenantId: string): Promise<string[]>;
  /** Saves the switch and bumps the tenant's keys version, so every copy of the app rebuilds its container. */
  setEnabled(tenantId: string, pluginId: string, enabled: boolean, now: number): Promise<void>;
}
