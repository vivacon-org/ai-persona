/** One third-party value a tenant may store (a plugin's credential field). The list comes from the plugins. */
export type TenantKeyDef = {
  name: string;
  label: string;
  secret: boolean;
  /** The plugin the key belongs to. */
  group: string;
  /** One value for all personas of the account (AI services). Others belong to one persona (its social accounts). */
  shared: boolean;
};

/** Longest value accepted for one key. */
export const TENANT_KEY_MAX = 4096;
