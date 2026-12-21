import {
  fingerprint,
  hashPassword,
  PASSWORD_ROUNDS,
  Signer,
  verifyPassword,
} from "@/modules/shared/infra/config/secrets";
import type { SettingsRepo } from "@/modules/shared/domain/port/settings-repo";
import { AuthError, SESSION_COOKIE, SESSION_DAYS } from "@/modules/settings/domain/valueobject/auth-error";
import type { AuthService } from "@/modules/settings/domain/port/auth-service";

export { AuthError, SESSION_COOKIE, SESSION_DAYS };

const DAY = 86_400_000;
const MAX_FAILS = 5;
const LOCK_MS = 60_000;
const AUTH_CACHE_MS = 60_000;
const LOCK_KEY = "state.loginLock";

type LoginLock = { fails: number; until: number };

/** Reads the stored login lock. Anything that is not a count/timestamp (missing, corrupt, edited by hand) counts as 0. */
function parseLoginLock(raw: string | null): LoginLock {
  const parsed: unknown = raw ? JSON.parse(raw) : {};
  const record: Record<string, unknown> =
    parsed && typeof parsed === "object" && !Array.isArray(parsed) ? Object.fromEntries(Object.entries(parsed)) : {};
  const count = (value: unknown): number =>
    typeof value === "number" && Number.isFinite(value) && value > 0 ? value : 0;
  return { fails: count(record.fails), until: count(record.until) };
}
const PASSWORD_KEY = "auth.password";
/** Rotated on logout; folded into the cookie fingerprint so every cookie issued before the rotation stops working. */
const SESSION_EPOCH_KEY = "auth.sessionEpoch";

/**
 * One owner account (email + PBKDF2 password hash), made only from the server command line. Login cookies are signed,
 * not stored. Each cookie carries a fingerprint of the password hash and the session epoch, so changing the password or
 * logging out (which rotates the epoch) revokes every session at once.
 */
export class Auth implements AuthService {
  private signer: Signer;
  private verifiedCache: Map<string, { validUntil: number; expiresAt: number }> = new Map();
  /** rounds: PBKDF2 rounds of this runtime (PASSWORD_ROUNDS). */
  constructor(
    private settingsRepo: SettingsRepo,
    private secret: string,
    private now: () => number = Date.now,
    private rounds: number = PASSWORD_ROUNDS.local,
  ) {
    this.signer = new Signer(secret);
  }

  /** Failed tries are kept in the database, so every copy of the app (Cloudflare runs several) counts the same. */
  private async lock(): Promise<LoginLock> {
    try {
      return parseLoginLock(await this.settingsRepo.get(LOCK_KEY));
    } catch {
      return { fails: 0, until: 0 };
    }
  }

  async needsSetup(): Promise<boolean> {
    return !(await this.settingsRepo.get(PASSWORD_KEY));
  }

  /** The one account. Only the server command (npm run account) calls this; there is no web route for it. */
  async setAccount(email: string, password: string): Promise<void> {
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) throw new AuthError("Enter a valid email", 400);
    checkStrength(password);
    await this.settingsRepo.set("auth.email", email.trim().toLowerCase());
    await this.settingsRepo.set(PASSWORD_KEY, await hashPassword(password, this.secret, this.rounds));
    await this.settingsRepo.delete(LOCK_KEY);
    this.verifiedCache.clear();
  }

  async email(): Promise<string | null> {
    return this.settingsRepo.get("auth.email");
  }

  async login(email: string, password: string): Promise<string> {
    const lock: LoginLock = await this.lock();
    if (this.now() < lock.until)
      throw new AuthError(`Too many tries. Wait ${Math.ceil((lock.until - this.now()) / 1000)} s.`, 429);
    const stored: string | null = await this.settingsRepo.get(PASSWORD_KEY);
    if (!stored) throw new AuthError("No account yet: run npm run account on the server", 409);
    const owner: string | null = await this.settingsRepo.get("auth.email");
    const emailOk: boolean = !owner || owner === email.trim().toLowerCase(); // accounts made before emails existed: password only
    const check: { ok: boolean; rehash: boolean } = await verifyPassword(password, stored, this.secret, this.rounds);
    if (!check.ok || !emailOk) {
      const fails: number = lock.fails + 1;
      await this.settingsRepo.set(
        LOCK_KEY,
        JSON.stringify(fails >= MAX_FAILS ? { fails: 0, until: this.now() + LOCK_MS } : { fails, until: 0 }),
      );
      throw new AuthError("Wrong email or password", 401);
    }
    if (lock.fails || lock.until) await this.settingsRepo.delete(LOCK_KEY);
    // old hash without the pepper, or made with other rounds: replace it now that we know the password
    if (check.rehash) await this.settingsRepo.set(PASSWORD_KEY, await hashPassword(password, this.secret, this.rounds));
    return this.issue();
  }

  /**
   * Revokes every session (there is one owner, so "log out" means "log out everywhere"), but only for a caller that
   * presents a valid session: a stranger cannot log the owner out. Other isolates may keep accepting a revoked cookie
   * for up to AUTH_CACHE_MS from their own verifiedCache.
   */
  async logout(cookie: string | undefined): Promise<void> {
    if (!(await this.check(cookie))) return;
    await this.settingsRepo.set(SESSION_EPOCH_KEY, crypto.randomUUID());
    this.verifiedCache.clear();
  }

  /** Password hash and session epoch, read in parallel (one round trip of latency). */
  private async sessionFingerprint(): Promise<string | null> {
    const [stored, epoch] = await Promise.all([
      this.settingsRepo.get(PASSWORD_KEY),
      this.settingsRepo.get(SESSION_EPOCH_KEY),
    ]);
    if (!stored) return null;
    // No epoch yet (never logged out): the fingerprint stays what it was, so cookies from before this change still work.
    return fingerprint(epoch ? `${stored}\n${epoch}` : stored);
  }

  /** "<expires>.<password fingerprint>.<signature>" */
  private async issue(): Promise<string> {
    const body: string = `${this.now() + SESSION_DAYS * DAY}.${(await this.sessionFingerprint()) ?? ""}`;
    return `${body}.${await this.signer.sign(body)}`;
  }

  async check(cookie: string | undefined): Promise<boolean> {
    if (!cookie) return false;
    const now: number = this.now();
    // Per-isolate cache: after a logout or password change on another isolate, this one may still accept the old
    // cookie until validUntil (at most AUTH_CACHE_MS = 60 s).
    const cached: { validUntil: number; expiresAt: number } | undefined = this.verifiedCache.get(cookie);
    if (cached && now < cached.validUntil && now < cached.expiresAt) return true;
    if (cached) this.verifiedCache.delete(cookie);

    const [expiresAt, passwordFingerprint, signature]: string[] = cookie.split(".");
    const expiresNum: number = Number(expiresAt);
    if (!expiresAt || !passwordFingerprint || !signature || expiresNum < now) return false;
    const expected: string | null = await this.sessionFingerprint();
    if (!expected || passwordFingerprint !== expected) return false;
    const ok: boolean = await this.signer.verify(`${expiresAt}.${passwordFingerprint}`, signature);
    if (ok) {
      if (this.verifiedCache.size > 20) this.verifiedCache.clear();
      this.verifiedCache.set(cookie, { validUntil: now + AUTH_CACHE_MS, expiresAt: expiresNum });
    }
    return ok;
  }
}

function checkStrength(password: string) {
  if (password.length < 8) throw new AuthError("Use at least 8 characters", 400);
}
