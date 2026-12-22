import { b64u, hashPassword, randomBytes, sha256, verifyPassword } from "@/modules/shared/infra/config/secrets";
import type { AuthCrypto } from "@/modules/accounts/domain/port/auth-crypto";

/** PBKDF2 passwords peppered with APP_SECRET, random 256-bit tokens, SHA-256 token hashes (WebCrypto only). */
export class WebAuthCrypto implements AuthCrypto {
  constructor(
    private pepper: string,
    private rounds: number,
  ) {}
  newId(prefix: string): string {
    return prefix + b64u(randomBytes(16));
  }
  newToken(): string {
    return b64u(randomBytes(32));
  }
  hashToken(token: string): Promise<string> {
    return sha256(token);
  }
  hashPassword(password: string): Promise<string> {
    return hashPassword(password, this.pepper, this.rounds);
  }
  verifyPassword(password: string, stored: string): Promise<{ ok: boolean; rehash: boolean }> {
    return verifyPassword(password, stored, this.pepper, this.rounds);
  }
}
