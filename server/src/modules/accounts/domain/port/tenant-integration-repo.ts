import type { FeatureChoices } from "@/modules/accounts/domain/valueobject/feature-choices";

/** Each tenant's on/off switch per plugin (a plugin without a row is on), and the providers it chose per feature. */
export interface TenantIntegrationRepo {
  /** Ids of the plugins this tenant turned off. */
  disabled(tenantId: string): Promise<string[]>;
  /** Saves the switch and bumps the tenant's keys version, so every copy of the app rebuilds its container. */
  setEnabled(tenantId: string, pluginId: string, enabled: boolean, now: number): Promise<void>;
  choices(tenantId: string): Promise<FeatureChoices>;
  /** Replaces one feature's choice (empty: automatic) and bumps the keys version, like setEnabled. */
  setChoice(tenantId: string, feature: string, choice: Readonly<Record<string, boolean>>, now: number): Promise<void>;
}
