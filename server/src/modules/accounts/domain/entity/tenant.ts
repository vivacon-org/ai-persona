/** An isolated workspace: every data row, media file and API key belongs to exactly one tenant. */
export type Tenant = {
  id: string;
  name: string;
  /** Bumped whenever an API key changes, so every copy of the app rebuilds that tenant's clients. */
  keysVersion: number;
  createdAt: number;
};
