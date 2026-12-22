export type KeyInfo = {
  name: string;
  label: string;
  secret: boolean;
  /** The integration (plugin) the key belongs to. */
  group: string;
  /** Saved for all personas of the account. */
  shared: boolean;
  set: boolean;
  hint: string;
};
