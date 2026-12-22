/** What the browser sees of one API key. */
export type TenantKeyInfo = {
  name: string;
  label: string;
  secret: boolean;
  /** The plugin the key belongs to. */
  group: string;
  set: boolean;
  /** Secrets: only the last 4 characters. Ids: the whole value. */
  hint: string;
};
