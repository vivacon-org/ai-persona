import type { FeatureChoices } from "@/modules/accounts/domain/valueobject/feature-choices";

/** Each persona's on/off switch per plugin (a plugin without a row is on), and the providers it chose per feature. */
export interface PersonaIntegrationRepo {
  /** Ids of the plugins this persona turned off. */
  disabled(personaId: string): Promise<string[]>;
  /** Saves the switch and bumps the persona's keys version, so every copy of the app rebuilds its container. */
  setEnabled(personaId: string, pluginId: string, enabled: boolean, now: number): Promise<void>;
  choices(personaId: string): Promise<FeatureChoices>;
  /** Replaces one feature's choice (empty: automatic) and bumps the keys version, like setEnabled. */
  setChoice(personaId: string, feature: string, choice: Readonly<Record<string, boolean>>, now: number): Promise<void>;
}
