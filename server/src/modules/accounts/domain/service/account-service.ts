import type { Clock } from "@/modules/shared/domain/port/clock";
import type { Log } from "@/modules/shared/domain/port/logger";
import { AuthError } from "@/modules/shared/domain/valueobject/auth-error";
import { errorMessage } from "@/modules/shared/domain/util/error-message";
import type { Persona } from "@/modules/accounts/domain/entity/persona";
import type { User } from "@/modules/accounts/domain/entity/user";
import type { AuthCrypto } from "@/modules/accounts/domain/port/auth-crypto";
import type { Mailer } from "@/modules/accounts/domain/port/mailer";
import type { PasswordResetRepo } from "@/modules/accounts/domain/port/password-reset-repo";
import type { SessionRepo } from "@/modules/accounts/domain/port/session-repo";
import type { UserRepo } from "@/modules/accounts/domain/port/user-repo";
import { LEGACY_PERSONA_ID, LEGACY_USER_ID } from "@/modules/accounts/domain/valueobject/legacy-persona";
import type { LoginResult } from "@/modules/accounts/domain/valueobject/login-result";
import { PERSONA_NAME_MAX } from "@/modules/accounts/domain/valueobject/persona-info";
import type { SessionInfo } from "@/modules/accounts/domain/valueobject/session-info";
import {
  LOCK_MS,
  MAX_FAILED_LOGINS,
  PASSWORD_MAX,
  PASSWORD_MIN,
  RESET_EMAIL_GAP_MS,
  RESET_TOKEN_MINUTES,
  SESSION_DAYS,
} from "@/modules/accounts/domain/valueobject/session-settings";

const DAY = 86_400_000;
const EMAIL: RegExp = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
/** A session found in the database is trusted by this copy of the app for this long without asking again. */
const SESSION_CACHE_MS = 30_000;
const SESSION_CACHE_MAX = 500;

export type AccountServiceDeps = {
  userRepo: UserRepo;
  sessionRepo: SessionRepo;
  passwordResetRepo: PasswordResetRepo;
  authCrypto: AuthCrypto;
  mailer: Mailer;
  clock: Clock;
  log: Log;
  /** false: only existing accounts can log in (no self-service sign-up). */
  signupOpen: boolean;
};

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

function checkEmail(email: string): string {
  const normalized: string = normalizeEmail(email);
  if (normalized.length > 254 || !EMAIL.test(normalized)) throw new AuthError("Enter a valid email", 400);
  return normalized;
}

function checkPassword(password: string): void {
  if (password.length < PASSWORD_MIN) throw new AuthError(`Use at least ${PASSWORD_MIN} characters`, 400);
  if (password.length > PASSWORD_MAX) throw new AuthError(`Use at most ${PASSWORD_MAX} characters`, 400);
}

/**
 * Sign-up, login, logout, sessions and password resets. Each sign-up makes a new persona: the user's first
 * persona, an isolated workspace. Sessions are random tokens; only their SHA-256 is stored, so a leaked database holds no usable cookie.
 */
export class AccountService {
  private readonly deps: AccountServiceDeps;
  private readonly cache: Map<string, { info: SessionInfo; until: number }> = new Map();
  private dummyHash: Promise<string> | null = null;

  constructor(deps: AccountServiceDeps) {
    this.deps = deps;
  }

  get signupOpen(): boolean {
    return this.deps.signupOpen;
  }

  /** Makes a new persona and its first user, and logs them in. */
  async register(input: {
    email: string;
    password: string;
    name?: string;
    userAgent?: string | null;
  }): Promise<LoginResult> {
    if (!this.deps.signupOpen) throw new AuthError("Sign-up is closed on this server", 403);
    const email: string = checkEmail(input.email);
    checkPassword(input.password);
    const now: number = this.deps.clock.now();
    const userId: string = this.deps.authCrypto.newId("u_");
    const persona: Persona = {
      id: this.deps.authCrypto.newId("t_"),
      userId,
      name: (input.name ?? "").trim().slice(0, PERSONA_NAME_MAX) || email.split("@")[0] || email,
      keysVersion: 0,
      createdAt: now,
    };
    const user: User = {
      id: userId,
      personaId: persona.id,
      email,
      passwordHash: await this.deps.authCrypto.hashPassword(input.password),
      failedLogins: 0,
      lockedUntil: 0,
      createdAt: now,
      updatedAt: now,
    };
    if (!(await this.deps.userRepo.create(user, persona)))
      throw new AuthError("An account with this email already exists. Log in or reset the password.", 409);
    this.deps.log.info("New account", { persona: persona.id });
    return this.startSession(user, input.userAgent ?? null);
  }

  async login(emailInput: string, password: string, userAgent: string | null = null): Promise<LoginResult> {
    const email: string = normalizeEmail(emailInput);
    const now: number = this.deps.clock.now();
    const user: User | null = email ? await this.deps.userRepo.findByEmail(email) : null;
    if (!user) {
      // Same work as a real check, so the answer time does not tell which emails have an account.
      this.dummyHash ??= this.deps.authCrypto.hashPassword("not-a-real-password");
      await this.deps.authCrypto.verifyPassword(password, await this.dummyHash);
      throw new AuthError("Wrong email or password", 401);
    }
    if (now < user.lockedUntil)
      throw new AuthError(`Too many tries. Wait ${Math.ceil((user.lockedUntil - now) / 1000)} s.`, 429);
    const check: { ok: boolean; rehash: boolean } = await this.deps.authCrypto.verifyPassword(
      password,
      user.passwordHash,
    );
    if (!check.ok) {
      await this.deps.userRepo.recordFailure(user.id, MAX_FAILED_LOGINS, now + LOCK_MS, now);
      throw new AuthError("Wrong email or password", 401);
    }
    // A burst of parallel guesses all pass the first check: one that matched after the lock was set still fails.
    const lockedUntil: number = (await this.deps.userRepo.find(user.id))?.lockedUntil ?? 0;
    if (this.deps.clock.now() < lockedUntil)
      throw new AuthError(`Too many tries. Wait ${Math.ceil((lockedUntil - this.deps.clock.now()) / 1000)} s.`, 429);
    if (check.rehash)
      await this.deps.userRepo.setPassword(user.id, await this.deps.authCrypto.hashPassword(password), now);
    if (user.failedLogins || user.lockedUntil) await this.deps.userRepo.clearFailures(user.id, now);
    return this.startSession(user, userAgent);
  }

  /** The session behind a cookie token, or null (missing, unknown, expired). */
  async session(token: string | undefined): Promise<SessionInfo | null> {
    if (!token || token.length > 200) return null;
    const now: number = this.deps.clock.now();
    const id: string = await this.deps.authCrypto.hashToken(token);
    const cached: { info: SessionInfo; until: number } | undefined = this.cache.get(id);
    if (cached && now < cached.until && now < cached.info.expiresAt) return cached.info;
    if (cached) this.cache.delete(id);
    const info: SessionInfo | null = await this.deps.sessionRepo.find(id, now);
    if (info) {
      if (this.cache.size >= SESSION_CACHE_MAX) this.cache.clear();
      this.cache.set(id, { info, until: now + SESSION_CACHE_MS });
    }
    return info;
  }

  /**
   * Opens another persona of the user (the caller checked it is theirs). The session is replaced, not edited: a copy of
   * the app that still has the old one cached can then never answer with the previous persona's data.
   */
  async openPersona(session: SessionInfo, personaId: string, userAgent: string | null = null): Promise<LoginResult> {
    const user: User | null = await this.deps.userRepo.find(session.userId);
    if (!user) throw new AuthError("Please log in", 401);
    await this.deps.userRepo.setPersona(user.id, personaId, this.deps.clock.now());
    const result: LoginResult = await this.startSession({ ...user, personaId }, userAgent);
    this.cache.delete(session.sessionId);
    await this.deps.sessionRepo.remove(session.sessionId);
    return result;
  }

  /** Ends this session only (other devices stay logged in). Other copies of the app may accept it for up to 30 s. */
  async logout(token: string | undefined): Promise<void> {
    if (!token) return;
    const id: string = await this.deps.authCrypto.hashToken(token);
    this.cache.delete(id);
    await this.deps.sessionRepo.remove(id);
  }

  /** Forgets cached sessions of this copy of the app (after a password change or key change). */
  forgetCachedSessions(personaId?: string): void {
    if (!personaId) return this.cache.clear();
    for (const [id, entry] of this.cache) if (entry.info.personaId === personaId) this.cache.delete(id);
  }

  /**
   * Emails a single-use reset link. Says nothing about whether the email has an account (the caller always answers
   * the same), and sends at most one email per account per minute.
   */
  async requestPasswordReset(emailInput: string, linkFor: (token: string) => string): Promise<void> {
    const email: string = normalizeEmail(emailInput);
    if (!EMAIL.test(email)) return;
    const user: User | null = await this.deps.userRepo.findByEmail(email);
    if (!user) return;
    const now: number = this.deps.clock.now();
    const latest: number | null = await this.deps.passwordResetRepo.latestFor(user.id);
    if (latest !== null && now - latest < RESET_EMAIL_GAP_MS) return;
    const token: string = this.deps.authCrypto.newToken();
    await this.deps.passwordResetRepo.create({
      id: await this.deps.authCrypto.hashToken(token),
      userId: user.id,
      createdAt: now,
      expiresAt: now + RESET_TOKEN_MINUTES * 60_000,
    });
    try {
      await this.deps.mailer.send({
        to: user.email,
        subject: "Reset your AI Persona password",
        text: [
          "Someone asked to reset the password of your AI Persona account.",
          "",
          `Open this link within ${RESET_TOKEN_MINUTES} minutes to choose a new password:`,
          linkFor(token),
          "",
          "If it was not you, ignore this email: your password stays the same.",
        ].join("\n"),
      });
    } catch (error) {
      this.deps.log.error(`Password reset email failed: ${errorMessage(error)}`, { user: user.id });
    }
  }

  /** Sets a new password from a reset link, and logs the account out everywhere. */
  async resetPassword(token: string, password: string): Promise<void> {
    checkPassword(password);
    const now: number = this.deps.clock.now();
    const userId: string | null = token
      ? await this.deps.passwordResetRepo.consume(await this.deps.authCrypto.hashToken(token), now)
      : null;
    if (!userId) throw new AuthError("This reset link is invalid or has expired. Ask for a new one.", 400);
    await this.deps.userRepo.setPassword(userId, await this.deps.authCrypto.hashPassword(password), now);
    await this.deps.sessionRepo.removeForUser(userId);
    this.cache.clear();
  }

  /** Changes the password of a logged-in user; every other session of that user ends. */
  async changePassword(session: SessionInfo, current: string, next: string): Promise<void> {
    checkPassword(next);
    const user: User | null = await this.deps.userRepo.find(session.userId);
    if (!user) throw new AuthError("Please log in", 401);
    if (!(await this.deps.authCrypto.verifyPassword(current, user.passwordHash)).ok)
      throw new AuthError("The current password is wrong", 400);
    const now: number = this.deps.clock.now();
    await this.deps.userRepo.setPassword(user.id, await this.deps.authCrypto.hashPassword(next), now);
    await this.deps.sessionRepo.removeForUser(user.id, session.sessionId);
    for (const [id, entry] of this.cache) if (entry.info.userId === user.id) this.cache.delete(id);
  }

  /**
   * The server command (npm run account): creates the operator's account in the 'owner' persona, or changes its
   * email and/or password. Logs that account out everywhere.
   */
  async setOwnerAccount(emailInput: string, password: string): Promise<void> {
    const email: string = checkEmail(emailInput);
    checkPassword(password);
    const now: number = this.deps.clock.now();
    const hash: string = await this.deps.authCrypto.hashPassword(password);
    const existing: User | null = await this.deps.userRepo.find(LEGACY_USER_ID);
    if (!existing) {
      const created: boolean = await this.deps.userRepo.create(
        {
          id: LEGACY_USER_ID,
          personaId: LEGACY_PERSONA_ID,
          email,
          passwordHash: hash,
          failedLogins: 0,
          lockedUntil: 0,
          createdAt: now,
          updatedAt: now,
        },
        { id: LEGACY_PERSONA_ID, userId: LEGACY_USER_ID, name: "Owner", keysVersion: 0, createdAt: now },
      );
      if (!created) throw new AuthError("Another account already uses this email", 409);
      return;
    }
    if (existing.email !== email && !(await this.deps.userRepo.setEmail(existing.id, email, now)))
      throw new AuthError("Another account already uses this email", 409);
    await this.deps.userRepo.setPassword(existing.id, hash, now);
    await this.deps.sessionRepo.removeForUser(existing.id);
    this.cache.clear();
  }

  /** The owner account's email, or null when there is none yet. */
  async ownerEmail(): Promise<string | null> {
    return (await this.deps.userRepo.find(LEGACY_USER_ID))?.email ?? null;
  }

  /** Hourly: expired sessions and reset links. */
  async prune(): Promise<void> {
    const now: number = this.deps.clock.now();
    await this.deps.sessionRepo.pruneExpired(now);
    await this.deps.passwordResetRepo.pruneExpired(now - DAY);
  }

  private async startSession(user: User, userAgent: string | null): Promise<LoginResult> {
    const token: string = this.deps.authCrypto.newToken();
    const now: number = this.deps.clock.now();
    await this.deps.sessionRepo.create({
      id: await this.deps.authCrypto.hashToken(token),
      userId: user.id,
      personaId: user.personaId,
      createdAt: now,
      expiresAt: now + SESSION_DAYS * DAY,
      userAgent: userAgent ? userAgent.slice(0, 300) : null,
    });
    return { token, userId: user.id, personaId: user.personaId, email: user.email };
  }
}
