import type { TwoFactor } from "@/modules/accounts/domain/entity/two-factor";

export interface TwoFactorRepo {
  find(userId: string): Promise<TwoFactor | null>;
  /** Saves a secret that waits for its first code. False when two-factor login is already on. */
  savePending(userId: string, secret: string, now: number): Promise<boolean>;
  /** Turns it on, with the time step of the first code and new recovery codes. */
  enable(userId: string, step: number, codeHashes: readonly string[], now: number): Promise<void>;
  /** Accepts a time step once, atomically: false when it, or a later one, was already used. */
  useStep(userId: string, step: number): Promise<boolean>;
  /** Deletes a recovery code, atomically: false when there is no such code. */
  useRecoveryCode(userId: string, codeHash: string): Promise<boolean>;
  countRecoveryCodes(userId: string): Promise<number>;
  replaceRecoveryCodes(userId: string, codeHashes: readonly string[]): Promise<void>;
  /** Turns it off and forgets the secret, the recovery codes and logins that wait for a code. */
  remove(userId: string): Promise<void>;
}
