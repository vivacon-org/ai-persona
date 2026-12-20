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

const DAY: 86400000 = 86_400_000;
const MAX_FAILS: 5 = 5;
const LOCK_MS: 60000 = 60_000;
const AUTH_CACHE_MS: 60000 = 60_000;
const LOCK_KEY: "state.loginLock" = "state.loginLock";

/** One owner account (email + PBKDF2 password hash), made only from the server command line. Login cookies are signed, not stored. */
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
  private async lock(): Promise<{ fails: number; until: number }> {
    try {
      return { fails: 0, until: 0, ...JSON.parse((await this.settingsRepo.get(LOCK_KEY)) ?? "{}") };
    } catch {
      return { fails: 0, until: 0 };
    }
  }

  async needsSetup() {
    return !(await this.settingsRepo.get("auth.password"));
  }

  /** The one account. Only the server command (npm run account) calls this; there is no web route for it. */
  async setAccount(email: string, password: string): Promise<void> {
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) throw new AuthError("Enter a valid email", 400);
    checkStrength(password);
    await this.settingsRepo.set("auth.email", email.trim().toLowerCase());
    await this.settingsRepo.set("auth.password", await hashPassword(password, this.secret, this.rounds));
    await this.settingsRepo.delete(LOCK_KEY);
    this.verifiedCache.clear();
  }

  async email() {
    return this.settingsRepo.get("auth.email");
  }

  async login(email: string, password: string): Promise<string> {
    const lock: { fails: number; until: number } = await this.lock();
    if (this.now() < lock.until)
      throw new AuthError(`Too many tries. Wait ${Math.ceil((lock.until - this.now()) / 1000)} s.`, 429);
    const stored: string | null = await this.settingsRepo.get("auth.password");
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
    if (check.rehash)
      await this.settingsRepo.set("auth.password", await hashPassword(password, this.secret, this.rounds));
    return this.issue();
  }

  /** "<expires>.<password fingerprint>.<signature>" */
  private async issue(): Promise<string> {
    const body: string = `${this.now() + SESSION_DAYS * DAY}.${await fingerprint((await this.settingsRepo.get("auth.password")) ?? "")}`;
    return `${body}.${await this.signer.sign(body)}`;
  }

  async check(cookie: string | undefined): Promise<boolean> {
    if (!cookie) return false;
    const now: number = this.now();
    const cached: { validUntil: number; expiresAt: number } | undefined = this.verifiedCache.get(cookie);
    if (cached && now < cached.validUntil && now < cached.expiresAt) return true;
    if (cached) this.verifiedCache.delete(cookie);

    const [expiresAt, passwordFingerprint, signature]: string[] = cookie.split(".");
    const expiresNum: number = Number(expiresAt);
    if (!expiresAt || !passwordFingerprint || !signature || expiresNum < now) return false;
    const stored: string | null = await this.settingsRepo.get("auth.password");
    if (!stored || passwordFingerprint !== (await fingerprint(stored))) return false;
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
