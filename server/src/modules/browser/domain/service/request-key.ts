import type { BrowserOrder } from "@/modules/browser/domain/valueobject/browser-order";

async function sha256(bytes: Uint8Array<ArrayBuffer>): Promise<string> {
  const digest: ArrayBuffer = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

/** The same for the same kind, format, prompt and pictures. */
export async function requestKeyOf({ kind, tall, prompt, pictures }: BrowserOrder): Promise<string> {
  const hashes: string[] = await Promise.all(pictures.map(({ bytes }) => sha256(new Uint8Array(bytes))));
  return sha256(new TextEncoder().encode(JSON.stringify([kind, tall, prompt, hashes])));
}
