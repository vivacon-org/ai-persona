import { b64u, hashPassword, randomBytes, sha256, Signer, verifyPassword } from "@/modules/shared/infra/config/secrets";
import type { AuthCrypto } from "@/modules/accounts/domain/port/auth-crypto";

/** PBKDF2 passwords peppered with APP_SECRET, random 256-bit tokens, SHA-256 token hashes (WebCrypto only). */
export class WebAuthCrypto implements AuthCrypto {
  private signer: Signer;
  constructor(
    private pepper: string,
    private rounds: number,
  ) {
    this.signer = new Signer(pepper);
  }
  newId(prefix: string): string {
    return prefix + b64u(randomBytes(16));
  }
  newToken(): string {
    return b64u(randomBytes(32));
  }
  hashToken(token: string): Promise<string> {
    return sha256(token);
  }
  sign(text: string): Promise<string> {
    return this.signer.sign(text);
  }
  verifySignature(text: string, signature: string): Promise<boolean> {
    return this.signer.verify(text, signature);
  }
  hashPassword(password: string): Promise<string> {
    return hashPassword(password, this.pepper, this.rounds);
  }
  verifyPassword(password: string, stored: string): Promise<{ ok: boolean; rehash: boolean }> {
    return verifyPassword(password, stored, this.pepper, this.rounds);
  }
}
