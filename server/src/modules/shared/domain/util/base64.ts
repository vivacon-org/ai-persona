type NativeBase64 = Uint8ArrayConstructor & { fromBase64?: (text: string) => Uint8Array<ArrayBuffer> };
type NativeBytes = Uint8Array & { toBase64?: () => string };

/** Works on Node and Cloudflare Workers (no Buffer there). Native where the runtime has it: a loop over 2 MB costs real CPU time. */
export function toBase64(bytes: Uint8Array): string {
  const native: NativeBytes = bytes;
  if (typeof native.toBase64 === "function") return native.toBase64();
  let binary: string = "";
  for (let i: number = 0; i < bytes.length; i += 0x8000)
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}

/** Decodes base64, with or without a "data:…;base64," prefix. */
export function fromBase64(text: string): Uint8Array<ArrayBuffer> {
  const clean: string = text.includes(",") ? (text.split(",").pop() ?? "") : text;
  const native: NativeBase64 = Uint8Array;
  if (typeof native.fromBase64 === "function") return native.fromBase64(clean);
  const binary: string = atob(clean);
  const bytes: Uint8Array<ArrayBuffer> = new Uint8Array(binary.length);
  for (let i: number = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}
