/** A person who logs in. Each user belongs to one tenant (the workspace that owns all the data). */
export type User = {
  id: string;
  tenantId: string;
  /** Trimmed and lower-cased. Unique across the app. */
  email: string;
  passwordHash: string;
  failedLogins: number;
  /** Epoch ms; 0 when not locked. */
  lockedUntil: number;
  createdAt: number;
  updatedAt: number;
};
