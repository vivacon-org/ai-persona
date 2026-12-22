import type { TenantKeyGroup, TenantKeyName } from "./tenant-key-def";

/** What the browser sees of one API key. */
export type TenantKeyInfo = {
  name: TenantKeyName;
  label: string;
  secret: boolean;
  group: TenantKeyGroup;
  set: boolean;
  /** Secrets: only the last 4 characters. Ids: the whole value. */
  hint: string;
};
