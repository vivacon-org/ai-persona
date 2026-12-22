// Password hashing and signed login cookies. WebCrypto only, so the same code runs on Node and Cloudflare Workers.
// The pepper is APP_SECRET: injected at runtime, never stored in the database.

const enc = new TextEncoder();
const subtle: () => SubtleCrypto = () => globalThis.crypto.subtle;

export const b64u: (bytes: Uint8Array) => string = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
export const unb64u: (encoded: string) => Uint8Array<ArrayBuffer> = (encoded: string) =>
  Uint8Array.from(atob(encoded.replace(/-/g, "+").replace(/_/g, "/")), (char) => char.charCodeAt(0));
export const randomBytes: (length: number) => Uint8Array<ArrayBuffer> = (length: number) =>
  globalThis.crypto.getRandomValues(new Uint8Array(length));

/**
 * PBKDF2 rounds for new hashes, per runtime. Local uses 100,000 (the Workers maximum).
 * Cloudflare's free plan allows 10 ms CPU per request, so it uses a lighter 20,000 (about 1.5 ms).
 * The pepper (APP_SECRET, never in the database) is what makes a stolen database useless on its own.
 */
export const PASSWORD_ROUNDS = {
  local: 100_000,
  cloudflare: 20_000,
} as const;

async function hmac(key: string, text: string) {
  const cryptoKey: CryptoKey = await subtle().importKey(
    "raw",
    enc.encode(key),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  return b64u(new Uint8Array(await subtle().sign("HMAC", cryptoKey, enc.encode(text))));
}

async function pbkdf2(input: string, salt: Uint8Array<ArrayBuffer>, rounds: number) {
  const key: CryptoKey = await subtle().importKey("raw", enc.encode(input), "PBKDF2", false, ["deriveBits"]);
  return new Uint8Array(
    await subtle().deriveBits({ name: "PBKDF2", hash: "SHA-256", salt, iterations: rounds }, key, 256),
  );
}

/** "pbkdf2p$<rounds>$<salt>$<hash>" of HMAC(pepper, password). A stolen database alone is not enough to guess passwords. */
export async function hashPassword(
  password: string,
  pepper: string,
  rounds: number = PASSWORD_ROUNDS.local,
): Promise<string> {
  const salt: Uint8Array<ArrayBuffer> = randomBytes(16);
  return `pbkdf2p$${rounds}$${b64u(salt)}$${b64u(await pbkdf2(await hmac(pepper, password), salt, rounds))}`;
}

/** ok, and rehash: true when the hash has no pepper or other rounds than this runtime uses (it is replaced after a good login). */
export async function verifyPassword(
  password: string,
  stored: string,
  pepper: string,
  rounds: number = PASSWORD_ROUNDS.local,
): Promise<{ ok: boolean; rehash: boolean }> {
  const wanted: number = rounds;
  const [kind, storedRounds, salt, hash]: string[] = stored.split("$");
  if (!salt || !hash || (kind !== "pbkdf2p" && kind !== "pbkdf2")) return { ok: false, rehash: false };
  const input: string = kind === "pbkdf2p" ? await hmac(pepper, password) : password;
  const matched: boolean = sameBytes(await pbkdf2(input, unb64u(salt), Number(storedRounds)), unb64u(hash));
  return { ok: matched, rehash: matched && (kind === "pbkdf2" || Number(storedRounds) !== wanted) };
}

function sameBytes(left: Uint8Array, right: Uint8Array) {
  let diff: number = left.length ^ right.length;
  for (let i: number = 0; i < Math.max(left.length, right.length); i++) diff |= (left[i] ?? 0) ^ (right[i] ?? 0);
  return diff === 0;
}

/** Signs login cookies with a key made from APP_SECRET. */
export class Signer {
  private key: Promise<CryptoKey>;
  constructor(secret: string) {
    this.key = subtle()
      .digest("SHA-256", enc.encode("cookie:" + secret))
      .then((digest) =>
        subtle().importKey("raw", digest, { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"]),
      );
  }
  async sign(text: string): Promise<string> {
    return b64u(new Uint8Array(await subtle().sign("HMAC", await this.key, enc.encode(text))));
  }
  /** Constant-time check (crypto.subtle.verify). */
  async verify(text: string, signature: string): Promise<boolean> {
    try {
      return await subtle().verify("HMAC", await this.key, unb64u(signature), enc.encode(text));
    } catch {
      return false;
    }
  }
}

/** SHA-256 of a text, base64url: what is stored instead of a session or reset token. */
export async function sha256(text: string): Promise<string> {
  return b64u(new Uint8Array(await subtle().digest("SHA-256", enc.encode(text))));
}

/** Short fingerprint of the password hash: changing the password makes old login cookies invalid. */
export async function fingerprint(text: string): Promise<string> {
  return b64u(new Uint8Array(await subtle().digest("SHA-256", enc.encode(text)))).slice(0, 12);
}
