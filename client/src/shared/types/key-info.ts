export type KeyInfo = {
  name: string;
  label: string;
  secret: boolean;
  /** The integration (plugin) the key belongs to. */
  group: string;
  set: boolean;
  hint: string;
};
