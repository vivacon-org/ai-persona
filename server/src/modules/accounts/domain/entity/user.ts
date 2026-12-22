/** A person who logs in. Owns one or more tenants (personas). */
export type User = {
  id: string;
  /** The persona that login opens: the last one used. */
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
