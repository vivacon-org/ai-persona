/** What the browser sees of one API key. */
export type PersonaKeyInfo = {
  name: string;
  label: string;
  secret: boolean;
  /** The plugin the key belongs to. */
  group: string;
  /** Saved for all personas of the account. */
  shared: boolean;
  set: boolean;
  /** Secrets: only the last 4 characters. Ids: the whole value. */
  hint: string;
};
