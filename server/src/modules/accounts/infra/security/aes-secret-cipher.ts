import { b64u, randomBytes, unb64u } from "@/modules/shared/infra/config/secrets";
import type { SecretCipher } from "@/modules/accounts/domain/port/secret-cipher";

const enc: TextEncoder = new TextEncoder();

/**
 * AES-256-GCM with a key derived (HKDF-SHA-256) from APP_SECRET, which is injected at runtime and never stored in the
 * database: a copy of the database alone does not reveal any API key. The context (persona + key name) is the
 * additional authenticated data, so a value copied to another persona or key does not decrypt.
 * Stored as "v1.<iv>.<ciphertext>".
 */
export class AesSecretCipher implements SecretCipher {
  private key: Promise<CryptoKey>;
  constructor(secret: string) {
    this.key = crypto.subtle
      .importKey("raw", enc.encode(secret), "HKDF", false, ["deriveKey"])
      .then((material) =>
        crypto.subtle.deriveKey(
          { name: "HKDF", hash: "SHA-256", salt: enc.encode("ai-persona"), info: enc.encode("tenant-keys/v1") },
          material,
          { name: "AES-GCM", length: 256 },
          false,
          ["encrypt", "decrypt"],
        ),
      );
  }
  async encrypt(plain: string, context: string): Promise<string> {
    const iv: Uint8Array<ArrayBuffer> = randomBytes(12);
    const encrypted: ArrayBuffer = await crypto.subtle.encrypt(
      { name: "AES-GCM", iv, additionalData: enc.encode(context) },
      await this.key,
      enc.encode(plain),
    );
    return `v1.${b64u(iv)}.${b64u(new Uint8Array(encrypted))}`;
  }
  async decrypt(stored: string, context: string): Promise<string> {
    const [version, iv, data]: string[] = stored.split(".");
    if (version !== "v1" || !iv || !data) throw new Error("Unknown secret format");
    const plain: ArrayBuffer = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: unb64u(iv), additionalData: enc.encode(context) },
      await this.key,
      unb64u(data),
    );
    return new TextDecoder().decode(plain);
  }
}
