/** An isolated workspace, shown to the user as a persona: every data row, media file and API key belongs to exactly one. */
export type Tenant = {
  id: string;
  /** The account it belongs to; null for the owner tenant before its account is made. */
  userId: string | null;
  /** The persona's name, as the user typed it. */
  name: string;
  /** Bumped whenever an API key changes, so every copy of the app rebuilds that tenant's clients. */
  keysVersion: number;
  createdAt: number;
};
