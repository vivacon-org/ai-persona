/** Authenticated encryption of small secrets at rest. context is bound to the ciphertext (a value only decrypts for it). */
export interface SecretCipher {
  encrypt(plain: string, context: string): Promise<string>;
  decrypt(stored: string, context: string): Promise<string>;
}
