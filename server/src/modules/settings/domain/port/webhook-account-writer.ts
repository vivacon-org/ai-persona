/** Remembers which provider accounts this persona linked, so webhook events reach it. */
export interface WebhookAccountWriter {
  /** Replaces the persona's accounts of one plugin; none stops its events. */
  replace(pluginId: string, accountIds: readonly string[], live: boolean): Promise<void>;
}
