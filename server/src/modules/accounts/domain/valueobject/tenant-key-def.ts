/** One third-party value a tenant may store (a plugin's credential field). The list comes from the plugins. */
export type TenantKeyDef = {
  name: string;
  label: string;
  secret: boolean;
  /** The plugin the key belongs to. */
  group: string;
};

/** Longest value accepted for one key. */
export const TENANT_KEY_MAX = 4096;
