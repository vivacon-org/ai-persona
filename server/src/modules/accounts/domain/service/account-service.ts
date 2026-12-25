import type { Clock } from "@/modules/shared/domain/port/clock";
import type { Log } from "@/modules/shared/domain/port/logger";
import { AuthError } from "@/modules/shared/domain/valueobject/auth-error";
import { errorMessage } from "@/modules/shared/domain/util/error-message";
import type { Persona } from "@/modules/accounts/domain/entity/persona";
import type { User } from "@/modules/accounts/domain/entity/user";
import type { AuthCrypto } from "@/modules/accounts/domain/port/auth-crypto";
import type { LoginChallengeRepo } from "@/modules/accounts/domain/port/login-challenge-repo";
import type { Mailer } from "@/modules/accounts/domain/port/mailer";
import type { PasswordResetRepo } from "@/modules/accounts/domain/port/password-reset-repo";
import type { SessionRepo } from "@/modules/accounts/domain/port/session-repo";
import type { UserRepo } from "@/modules/accounts/domain/port/user-repo";
import { LEGACY_PERSONA_ID, LEGACY_USER_ID } from "@/modules/accounts/domain/valueobject/legacy-persona";
import { clientNetwork } from "@/modules/accounts/domain/valueobject/client-network";
import { deviceName } from "@/modules/accounts/domain/valueobject/device-name";
import type { LoginClient } from "@/modules/accounts/domain/valueobject/login-client";
import type { LoginOutcome } from "@/modules/accounts/domain/valueobject/login-outcome";
import type { LoginResult } from "@/modules/accounts/domain/valueobject/login-result";
import { PERSONA_NAME_MAX } from "@/modules/accounts/domain/valueobject/persona-info";
import type { SessionInfo } from "@/modules/accounts/domain/valueobject/session-info";
import type { TwoFactorSetup } from "@/modules/accounts/domain/valueobject/two-factor-setup";
import type { TwoFactorStatus } from "@/modules/accounts/domain/valueobject/two-factor-status";
import {
  CHALLENGE_MINUTES,
  RESET_EMAIL_GAP_MS,
  RESET_TOKEN_MINUTES,
  SESSION_DAYS,
} from "@/modules/accounts/domain/valueobject/session-settings";
import { DeviceTokens } from "./device-tokens";
import { checkPassword } from "./password-policy";
import type { ThrottleService } from "./throttle-service";
import type { TwoFactorService } from "./two-factor-service";

const DAY = 86_400_000;
const EMAIL: RegExp = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
/** A session found in the database is trusted by this copy of the app for this long without asking again. */
const SESSION_CACHE_MS = 30_000;
const SESSION_CACHE_MAX = 500;

export type AccountServiceDeps = {
  userRepo: UserRepo;
  sessionRepo: SessionRepo;
  passwordResetRepo: PasswordResetRepo;
  loginChallengeRepo: LoginChallengeRepo;
  throttleService: ThrottleService;
  twoFactorService: TwoFactorService;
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

/**
 * Sign-up, login, logout, sessions and password resets. Each sign-up makes a new persona: the user's first
 * persona, an isolated workspace. Sessions are random tokens; only their SHA-256 is stored, so a leaked database holds no usable cookie.
 */
export class AccountService {
  private readonly deps: AccountServiceDeps;
  private readonly cache: Map<string, { info: SessionInfo; until: number }> = new Map();
  private readonly deviceTokens: DeviceTokens;
  private dummyHash: Promise<string> | null = null;

  constructor(deps: AccountServiceDeps) {
    this.deps = deps;
    this.deviceTokens = new DeviceTokens(deps.authCrypto);
  }

  get signupOpen(): boolean {
    return this.deps.signupOpen;
  }

  /** Makes a new persona and its first user, and logs them in. */
  async register(input: {
    email: string;
    password: string;
    name?: string;
    client?: LoginClient;
  }): Promise<LoginResult> {
    if (!this.deps.signupOpen) throw new AuthError("Sign-up is closed on this server", 403);
    const email: string = checkEmail(input.email);
    checkPassword(input.password, email);
    await this.deps.throttleService.attempt("register", clientNetwork(input.client?.ip ?? null));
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
      createdAt: now,
      updatedAt: now,
    };
    if (!(await this.deps.userRepo.create(user, persona)))
      throw new AuthError("An account with this email already exists. Log in or reset the password.", 409);
    this.deps.log.info("New account", { persona: persona.id });
    return this.startSession(user, input.client ?? {});
  }

  /**
   * Checks email and password. With two-factor login on, the answer is a challenge for completeLogin, not a session.
   * An unknown email is counted, locked and answered like a known one, so nothing here tells which emails have an account.
   */
  async login(emailInput: string, password: string, client: LoginClient = {}): Promise<LoginOutcome> {
    const { throttleService, authCrypto, userRepo } = this.deps;
    const email: string = normalizeEmail(emailInput).slice(0, 254);
    const network: string | null = clientNetwork(client.ip ?? null);
    const subject: string = await this.attemptSubject(email, client);
    await throttleService.attempt("login-network", network);
    await throttleService.attempt("login", subject);
    const user: User | null = email ? await userRepo.findByEmail(email) : null;
    // Same work without a user as with one, so the answer time tells nothing either.
    this.dummyHash ??= authCrypto.hashPassword("not-a-real-password");
    const check: { ok: boolean; rehash: boolean } = await authCrypto.verifyPassword(
      password,
      user?.passwordHash ?? (await this.dummyHash),
    );
    if (!user || !check.ok) throw new AuthError("Wrong email or password", 401);
    await throttleService.clear("login", subject);
    await throttleService.giveBack("login-network", network);
    if (check.rehash)
      await userRepo.setPassword(user.id, await authCrypto.hashPassword(password), this.deps.clock.now());
    if (!(await this.deps.twoFactorService.enabled(user.id)))
      return { session: await this.startLogin(user, client), challenge: null };
    const challenge: string = authCrypto.newToken();
    await this.deps.loginChallengeRepo.create({
      id: await authCrypto.hashToken(challenge),
      userId: user.id,
      expiresAt: this.deps.clock.now() + CHALLENGE_MINUTES * 60_000,
    });
    return { session: null, challenge };
  }

  /** Second step of a login with two-factor on: a code of the authenticator app, or a recovery code. */
  async completeLogin(challenge: string, code: string, client: LoginClient = {}): Promise<LoginResult> {
    const { authCrypto, loginChallengeRepo, throttleService, twoFactorService, userRepo, clock } = this.deps;
    const expired: AuthError = new AuthError("This login has expired. Log in again.", 401);
    const id: string = await authCrypto.hashToken(challenge);
    const userId: string | null = await loginChallengeRepo.find(id, clock.now());
    const user: User | null = userId ? await userRepo.find(userId) : null;
    if (!user) throw expired;
    const subject: string = await this.attemptSubject(user.email, client);
    await throttleService.attempt("two-factor", subject);
    if (!(await twoFactorService.verify(user.id, code))) throw new AuthError("Wrong code", 400);
    if (!(await loginChallengeRepo.consume(id, clock.now()))) throw expired;
    await throttleService.clear("two-factor", subject);
    return this.startLogin(user, client);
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
  async openPersona(session: SessionInfo, personaId: string, client: LoginClient = {}): Promise<LoginResult> {
    const user: User | null = await this.deps.userRepo.find(session.userId);
    if (!user) throw new AuthError("Please log in", 401);
    await this.deps.userRepo.setPersona(user.id, personaId, this.deps.clock.now());
    const result: LoginResult = await this.startSession({ ...user, personaId }, client);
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

  /** Ends every other session of the user. Other copies of the app may accept them for up to 30 s. */
  async logoutOthers(session: SessionInfo): Promise<void> {
    await this.deps.sessionRepo.removeForUser(session.userId, session.sessionId);
    this.forgetUserSessions(session.userId);
  }

  /** Forgets cached sessions of this copy of the app (after a password change or key change). */
  forgetCachedSessions(personaId?: string): void {
    if (!personaId) return this.cache.clear();
    for (const [id, entry] of this.cache) if (entry.info.personaId === personaId) this.cache.delete(id);
  }

  /** Whether emails reach their reader, or only the server's log. */
  get sendsEmail(): boolean {
    return this.deps.mailer.delivers;
  }

  /**
   * Emails a single-use reset link. Says nothing about whether the email has an account (the caller always answers
   * the same), and sends at most one email per account per minute.
   */
  async requestPasswordReset(
    emailInput: string,
    linkFor: (token: string) => string,
    client: LoginClient = {},
  ): Promise<void> {
    await this.deps.throttleService.attempt("forgot", clientNetwork(client.ip ?? null));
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

  /**
   * Sets a new password from a reset link, and logs the account out everywhere. Returns the device token of this
   * browser: its owner read the account's email, so a lock caused by somebody else does not hold it.
   */
  async resetPassword(token: string, password: string): Promise<{ deviceToken: string }> {
    const now: number = this.deps.clock.now();
    checkPassword(password, "");
    const userId: string | null = token
      ? await this.deps.passwordResetRepo.consume(await this.deps.authCrypto.hashToken(token), now)
      : null;
    const user: User | null = userId ? await this.deps.userRepo.find(userId) : null;
    if (!user) throw new AuthError("This reset link is invalid or has expired. Ask for a new one.", 400);
    await this.deps.userRepo.setPassword(user.id, await this.deps.authCrypto.hashPassword(password), now);
    await this.deps.sessionRepo.removeForUser(user.id);
    await this.deps.loginChallengeRepo.removeForUser(user.id);
    this.forgetUserSessions(user.id);
    await this.notify(
      user,
      "Your AI Persona password was changed",
      "The password of your AI Persona account was reset.",
    );
    return { deviceToken: await this.deviceTokens.issue(user.email) };
  }

  /** Changes the password of a logged-in user; every other session of that user ends. */
  async changePassword(session: SessionInfo, current: string, next: string): Promise<void> {
    checkPassword(next, session.email);
    const user: User = await this.confirmPassword(session, current);
    const now: number = this.deps.clock.now();
    await this.deps.userRepo.setPassword(user.id, await this.deps.authCrypto.hashPassword(next), now);
    await this.deps.loginChallengeRepo.removeForUser(user.id);
    await this.logoutOthers(session);
    await this.notify(
      user,
      "Your AI Persona password was changed",
      "The password of your AI Persona account was changed.",
    );
  }

  twoFactorStatus(session: SessionInfo): Promise<TwoFactorStatus> {
    return this.deps.twoFactorService.status(session.userId);
  }

  /** First step of turning two-factor login on: the secret for the authenticator app. */
  async beginTwoFactor(session: SessionInfo, password: string): Promise<TwoFactorSetup> {
    const user: User = await this.confirmPassword(session, password);
    return this.deps.twoFactorService.begin(user.id, user.email);
  }

  /** Turns two-factor login on with the first code. Other sessions end: they never gave a code. */
  async enableTwoFactor(session: SessionInfo, code: string): Promise<string[]> {
    const codes: string[] = await this.deps.twoFactorService.enable(session.userId, code);
    await this.logoutOthers(session);
    await this.notify(
      { id: session.userId, email: session.email },
      "Two-factor login is on",
      "Two-factor login was turned on for your AI Persona account.",
    );
    return codes;
  }

  async disableTwoFactor(session: SessionInfo, password: string, code: string): Promise<void> {
    const user: User = await this.confirmPassword(session, password);
    await this.confirmCode(user.id, code);
    await this.deps.twoFactorService.disable(user.id);
    await this.notify(user, "Two-factor login is off", "Two-factor login was turned off for your AI Persona account.");
  }

  /** New recovery codes; the old ones stop working. */
  async renewRecoveryCodes(session: SessionInfo, password: string, code: string): Promise<string[]> {
    const user: User = await this.confirmPassword(session, password);
    await this.confirmCode(user.id, code);
    return this.deps.twoFactorService.renewRecoveryCodes(user.id);
  }

  /** Refuses the operator's account: the server's local tools and files belong to it. */
  requireAccountDeletable(session: SessionInfo): void {
    if (session.userId === LEGACY_USER_ID)
      throw new AuthError("This account runs the server, so it cannot be deleted here.", 409);
  }

  /**
   * Deletes the account for good: its login, sessions and personas. The data and files of the personas are the
   * platform's work (PersonaEraser). Asks for the password, and for a code when two-factor login is on.
   */
  async deleteAccount(session: SessionInfo, password: string, code: string): Promise<void> {
    this.requireAccountDeletable(session);
    const user: User = await this.confirmPassword(session, password);
    if (await this.deps.twoFactorService.enabled(user.id)) await this.confirmCode(user.id, code);
    await this.deps.userRepo.remove(user.id, this.deps.clock.now());
    this.forgetUserSessions(user.id);
    this.deps.log.info("Account deleted");
    await this.notify(
      user,
      "Your AI Persona account was deleted",
      "Your AI Persona account, its personas and everything stored in them were deleted, as asked from your account settings.",
      "Posts that were already published stay online. To end AI Persona's access to your social accounts, also remove it in the settings of each network.",
    );
  }

  /**
   * The server command (npm run account): creates the operator's account in the 'owner' persona, or changes its
   * email and/or password. Logs that account out everywhere and turns its two-factor login off: whoever runs the server
   * can always get back in.
   */
  async setOwnerAccount(emailInput: string, password: string): Promise<void> {
    const email: string = checkEmail(emailInput);
    checkPassword(password, email);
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
    await this.deps.twoFactorService.disable(existing.id);
    await this.deps.throttleService.clear("login", email);
    await this.deps.sessionRepo.removeForUser(existing.id);
    this.cache.clear();
  }

  /** The owner account's email, or null when there is none yet. */
  async ownerEmail(): Promise<string | null> {
    return (await this.deps.userRepo.find(LEGACY_USER_ID))?.email ?? null;
  }

  /** Hourly: expired sessions, reset links, unfinished logins and attempt counts. */
  async prune(): Promise<void> {
    const now: number = this.deps.clock.now();
    await this.deps.sessionRepo.pruneExpired(now);
    await this.deps.passwordResetRepo.pruneExpired(now - DAY);
    await this.deps.loginChallengeRepo.pruneExpired(now);
    await this.deps.throttleService.prune();
  }

  /** Asks a logged-in user for the password again: 400, not 401, because a 401 would log the browser out. */
  private async confirmPassword(session: SessionInfo, password: string): Promise<User> {
    const user: User | null = await this.deps.userRepo.find(session.userId);
    if (!user) throw new AuthError("Please log in", 401);
    await this.deps.throttleService.attempt("password", user.id);
    if (!(await this.deps.authCrypto.verifyPassword(password, user.passwordHash)).ok)
      throw new AuthError("The current password is wrong", 400);
    await this.deps.throttleService.clear("password", user.id);
    return user;
  }

  private async confirmCode(userId: string, code: string): Promise<void> {
    await this.deps.throttleService.attempt("two-factor", userId);
    if (!(await this.deps.twoFactorService.verify(userId, code))) throw new AuthError("Wrong code", 400);
    await this.deps.throttleService.clear("two-factor", userId);
  }

  /** Whose attempts are counted: the account's, apart for each browser that logged in to it before. */
  private async attemptSubject(email: string, client: LoginClient): Promise<string> {
    const device: string | null = await this.deviceTokens.read(email, client.deviceToken);
    return device ? `${email}:${device}` : email;
  }

  private forgetUserSessions(userId: string): void {
    for (const [id, entry] of this.cache) if (entry.info.userId === userId) this.cache.delete(id);
  }

  /** The session of a finished login. A browser that never logged in to this account before is told to its owner. */
  private async startLogin(user: User, client: LoginClient): Promise<LoginResult> {
    const known: boolean = (await this.deviceTokens.read(user.email, client.deviceToken)) !== null;
    const result: LoginResult = await this.startSession(user, client);
    if (!known && (await this.mayEmailAboutDevice(user.id)))
      await this.notify(
        user,
        "New login to your AI Persona account",
        [
          "Someone logged in to your AI Persona account from a browser it has not seen before.",
          "",
          `Time: ${new Date(this.deps.clock.now()).toISOString().slice(0, 16).replace("T", " ")} UTC`,
          `Browser: ${deviceName(client.userAgent)}`,
          `IP address: ${client.ip ?? "unknown"}`,
          "",
          "If it was you, there is nothing to do. A private window or cleared cookies also count as a new browser.",
        ].join("\n"),
      );
    return result;
  }

  private async mayEmailAboutDevice(userId: string): Promise<boolean> {
    try {
      await this.deps.throttleService.attempt("device-email", userId);
      return true;
    } catch (error) {
      if (error instanceof AuthError) return false;
      throw error;
    }
  }

  /** Tells the user about their login. It happened already, so a failed email only goes to the log. */
  private async notify(
    user: Pick<User, "id" | "email">,
    subject: string,
    what: string,
    advice: string = "If it was not you, reset your password now with Forgot password on the login page.",
  ): Promise<void> {
    try {
      await this.deps.mailer.send({ to: user.email, subject, text: [what, "", advice].join("\n") });
    } catch (error) {
      this.deps.log.error(`Security email failed: ${errorMessage(error)}`, { user: user.id });
    }
  }

  private async startSession(user: User, client: LoginClient): Promise<LoginResult> {
    const known: string | null = await this.deviceTokens.read(user.email, client.deviceToken);
    const deviceToken: string =
      known && client.deviceToken ? client.deviceToken : await this.deviceTokens.issue(user.email);
    const token: string = this.deps.authCrypto.newToken();
    const now: number = this.deps.clock.now();
    await this.deps.sessionRepo.create({
      id: await this.deps.authCrypto.hashToken(token),
      userId: user.id,
      personaId: user.personaId,
      createdAt: now,
      expiresAt: now + SESSION_DAYS * DAY,
      userAgent: client.userAgent ? client.userAgent.slice(0, 300) : null,
    });
    return { token, deviceToken, userId: user.id, personaId: user.personaId, email: user.email };
  }
}
