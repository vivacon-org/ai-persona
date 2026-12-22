import type { Clock } from "@/modules/shared/domain/port/clock";
import type { Log } from "@/modules/shared/domain/port/logger";
import { AuthError } from "@/modules/shared/domain/valueobject/auth-error";
import type { AuthCrypto } from "@/modules/accounts/domain/port/auth-crypto";
import type { ThrottleRepo } from "@/modules/accounts/domain/port/throttle-repo";
import {
  THROTTLE_POLICIES,
  type ThrottleKind,
  type ThrottlePolicy,
} from "@/modules/accounts/domain/valueobject/throttle-policy";

/**
 * Slows down guessing. An attempt is counted before it is checked, and taken back when it was a good one, so many
 * guesses at once get no more tries than one after another. A null subject (e.g. an unknown address) is not counted.
 */
export class ThrottleService {
  constructor(
    private throttleRepo: ThrottleRepo,
    private authCrypto: AuthCrypto,
    private clock: Clock,
    private log: Log,
  ) {}

  /** Counts an attempt; throws 429 while locked. */
  async attempt(kind: ThrottleKind, subject: string | null): Promise<void> {
    if (subject === null) return;
    const policy: ThrottlePolicy = THROTTLE_POLICIES[kind];
    const now: number = this.clock.now();
    const { attempts, lockedUntil } = await this.throttleRepo.attempt(await this.id(kind, subject), policy, now);
    if (lockedUntil !== null)
      throw new AuthError(`Too many tries. Wait ${Math.max(1, Math.ceil((lockedUntil - now) / 1000))} s.`, 429);
    if (attempts === policy.maxAttempts) this.log.warn("Too many attempts: locked for a while", { kind });
  }

  async giveBack(kind: ThrottleKind, subject: string | null): Promise<void> {
    if (subject !== null) await this.throttleRepo.giveBack(await this.id(kind, subject));
  }

  async clear(kind: ThrottleKind, subject: string): Promise<void> {
    await this.throttleRepo.clear(await this.id(kind, subject));
  }

  prune(): Promise<void> {
    return this.throttleRepo.pruneExpired(this.clock.now());
  }

  private id(kind: ThrottleKind, subject: string): Promise<string> {
    return this.authCrypto.sign(`throttle:${kind}:${subject}`);
  }
}
