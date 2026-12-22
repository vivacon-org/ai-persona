import type { AuthCrypto } from "@/modules/accounts/domain/port/auth-crypto";

/**
 * Marks browsers that logged in to an account before. Their attempts are counted apart, so somebody else guessing the
 * password locks out strangers, not the owner of the account. It is no login: password and code are still asked.
 */
export class DeviceTokens {
  constructor(private authCrypto: AuthCrypto) {}

  async issue(email: string): Promise<string> {
    const id: string = this.authCrypto.newId("d_");
    return `${id}.${await this.authCrypto.sign(message(email, id))}`;
  }

  /** The device's id when the token was made for this account, else null. */
  async read(email: string, token: string | undefined): Promise<string | null> {
    const [id, signature, rest] = (token ?? "").split(".");
    if (!id || !signature || rest !== undefined) return null;
    return (await this.authCrypto.verifySignature(message(email, id), signature)) ? id : null;
  }
}

function message(email: string, id: string): string {
  return `device:${email}:${id}`;
}
