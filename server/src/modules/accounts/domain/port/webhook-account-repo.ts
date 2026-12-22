/** Which personas a provider account's webhook events go to. Only accounts proven by an OAuth link are listed. */
export interface WebhookAccountRepo {
  /** Every persona that linked this account (two customers may manage the same Page). */
  personasOf(pluginId: string, accountId: string): Promise<string[]>;
  /** Replaces the persona's accounts of one plugin. live: the provider accepted the subscription. */
  replace(
    personaId: string,
    pluginId: string,
    accountIds: readonly string[],
    live: boolean,
    now: number,
  ): Promise<void>;
  /** Whether any of the persona's accounts gets events pushed. */
  live(personaId: string): Promise<boolean>;
}
