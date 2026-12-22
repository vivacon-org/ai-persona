import type { OneTimeCodes } from "@/modules/accounts/domain/port/one-time-codes";
import { randomBytes } from "@/modules/shared/infra/config/secrets";

const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
const STEP_MS = 30_000;

export function base32(bytes: Uint8Array): string {
  let bits: string = "";
  for (const byte of bytes) bits += byte.toString(2).padStart(8, "0");
  return (bits.match(/.{1,5}/g) ?? []).map((group) => ALPHABET[Number.parseInt(group.padEnd(5, "0"), 2)]).join("");
}

function fromBase32(text: string): Uint8Array<ArrayBuffer> {
  const bits: string = [...text].map((char) => ALPHABET.indexOf(char).toString(2).padStart(5, "0")).join("");
  return Uint8Array.from((bits.match(/.{8}/g) ?? []).map((byte) => Number.parseInt(byte, 2)));
}

/** TOTP with WebCrypto, so the same on Node and Workers. */
export class TotpCodes implements OneTimeCodes {
  newSecret(): string {
    return base32(randomBytes(20));
  }

  /** 50 random bits as "ABCDE-FGHIJ". */
  newRecoveryCode(): string {
    const text: string = base32(randomBytes(7)).slice(0, 10);
    return `${text.slice(0, 5)}-${text.slice(5)}`;
  }

  async stepOf(secret: string, code: string, now: number): Promise<number | null> {
    if (!/^\d{6}$/.test(code)) return null;
    const key: CryptoKey = await crypto.subtle.importKey(
      "raw",
      fromBase32(secret),
      { name: "HMAC", hash: "SHA-1" },
      false,
      ["sign"],
    );
    const current: number = Math.floor(now / STEP_MS);
    let found: number | null = null;
    for (const step of [current - 1, current, current + 1]) if ((await this.codeAt(key, step)) === code) found = step;
    return found;
  }

  private async codeAt(key: CryptoKey, step: number): Promise<string> {
    const counter: DataView<ArrayBuffer> = new DataView(new ArrayBuffer(8));
    counter.setBigUint64(0, BigInt(step));
    const mac: DataView = new DataView(await crypto.subtle.sign("HMAC", key, counter.buffer));
    const offset: number = mac.getUint8(mac.byteLength - 1) & 0xf;
    return String((mac.getUint32(offset) & 0x7fffffff) % 1_000_000).padStart(6, "0");
  }
}
