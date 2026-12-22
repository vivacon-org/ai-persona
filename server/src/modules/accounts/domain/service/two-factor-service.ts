import type { Clock } from "@/modules/shared/domain/port/clock";
import { AuthError } from "@/modules/shared/domain/valueobject/auth-error";
import type { TwoFactor } from "@/modules/accounts/domain/entity/two-factor";
import type { AuthCrypto } from "@/modules/accounts/domain/port/auth-crypto";
import type { OneTimeCodes } from "@/modules/accounts/domain/port/one-time-codes";
import type { SecretCipher } from "@/modules/accounts/domain/port/secret-cipher";
import type { TwoFactorRepo } from "@/modules/accounts/domain/port/two-factor-repo";
import type { TwoFactorSetup } from "@/modules/accounts/domain/valueobject/two-factor-setup";
import type { TwoFactorStatus } from "@/modules/accounts/domain/valueobject/two-factor-status";

const RECOVERY_CODES = 10;
const ISSUER = "AI Persona";

/** Two-factor login of a user: an authenticator app, and one-time recovery codes for when it is lost. */
export class TwoFactorService {
  constructor(
    private twoFactorRepo: TwoFactorRepo,
    private oneTimeCodes: OneTimeCodes,
    private secretCipher: SecretCipher,
    private authCrypto: AuthCrypto,
    private clock: Clock,
  ) {}

  async enabled(userId: string): Promise<boolean> {
    return Boolean((await this.twoFactorRepo.find(userId))?.enabledAt);
  }

  async status(userId: string): Promise<TwoFactorStatus> {
    const enabled: boolean = await this.enabled(userId);
    return { enabled, recoveryCodesLeft: enabled ? await this.twoFactorRepo.countRecoveryCodes(userId) : 0 };
  }

  /** Makes a secret for the authenticator app. Nothing changes at login until enable() got a code from it. */
  async begin(userId: string, email: string): Promise<TwoFactorSetup> {
    const secret: string = this.oneTimeCodes.newSecret();
    const encrypted: string = await this.secretCipher.encrypt(secret, secretContext(userId));
    if (!(await this.twoFactorRepo.savePending(userId, encrypted, this.clock.now())))
      throw new AuthError("Two-factor login is already on", 409);
    const label: string = encodeURIComponent(`${ISSUER}:${email}`);
    return { secret, uri: `otpauth://totp/${label}?secret=${secret}&issuer=${encodeURIComponent(ISSUER)}` };
  }

  /** Turns it on with the first code of the app; returns the recovery codes, which are shown this once. */
  async enable(userId: string, code: string): Promise<string[]> {
    const pending: TwoFactor | null = await this.twoFactorRepo.find(userId);
    if (!pending) throw new AuthError("Start the setup again", 409);
    if (pending.enabledAt) throw new AuthError("Two-factor login is already on", 409);
    const step: number | null = await this.stepOf(pending, code);
    if (step === null) throw new AuthError("Wrong code", 400);
    const codes: string[] = this.newRecoveryCodes();
    await this.twoFactorRepo.enable(userId, step, await this.hashes(userId, codes), this.clock.now());
    return codes;
  }

  /** Whether a code of the app, or a recovery code, is right. Either works once. */
  async verify(userId: string, code: string): Promise<boolean> {
    const twoFactor: TwoFactor | null = await this.twoFactorRepo.find(userId);
    if (!twoFactor?.enabledAt) return false;
    const step: number | null = await this.stepOf(twoFactor, code);
    if (step !== null) return this.twoFactorRepo.useStep(userId, step);
    const recoveryCode: string = normalizeRecoveryCode(code);
    if (recoveryCode.length !== 10) return false;
    return this.twoFactorRepo.useRecoveryCode(userId, await this.hash(userId, recoveryCode));
  }

  async renewRecoveryCodes(userId: string): Promise<string[]> {
    const codes: string[] = this.newRecoveryCodes();
    await this.twoFactorRepo.replaceRecoveryCodes(userId, await this.hashes(userId, codes));
    return codes;
  }

  disable(userId: string): Promise<void> {
    return this.twoFactorRepo.remove(userId);
  }

  private async stepOf(twoFactor: TwoFactor, code: string): Promise<number | null> {
    const digits: string = code.replace(/\s/g, "");
    if (!/^\d{6}$/.test(digits)) return null;
    const secret: string = await this.secretCipher.decrypt(twoFactor.secret, secretContext(twoFactor.userId));
    return this.oneTimeCodes.stepOf(secret, digits, this.clock.now());
  }

  private newRecoveryCodes(): string[] {
    return Array.from({ length: RECOVERY_CODES }, () => this.oneTimeCodes.newRecoveryCode());
  }

  private hashes(userId: string, codes: string[]): Promise<string[]> {
    return Promise.all(codes.map((code) => this.hash(userId, normalizeRecoveryCode(code))));
  }

  private hash(userId: string, code: string): Promise<string> {
    return this.authCrypto.sign(`recovery-code:${userId}:${code}`);
  }
}

function secretContext(userId: string): string {
  return `two-factor:${userId}`;
}

function normalizeRecoveryCode(code: string): string {
  return code.replace(/[\s-]/g, "").toUpperCase();
}
