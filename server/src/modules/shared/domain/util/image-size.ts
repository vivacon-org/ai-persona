export type ImageSize = { width: number; height: number };

/** The size written in a JPEG or PNG file; null for anything else. */
export function imageSizeOf(bytes: Uint8Array): ImageSize | null {
  const view: DataView = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (bytes.length > 24 && view.getUint32(0) === 0x89504e47)
    return { width: view.getUint32(16), height: view.getUint32(20) };
  if (bytes.length < 4 || view.getUint16(0) !== 0xffd8) return null;
  let at: number = 2;
  while (at + 9 < bytes.length && bytes[at] === 0xff) {
    const marker: number = bytes[at + 1] ?? 0;
    // Start of frame: C0 to CF, without the tables (C4, C8, CC) that share the range.
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc)
      return { height: view.getUint16(at + 5), width: view.getUint16(at + 7) };
    at += 2 + view.getUint16(at + 2);
  }
  return null;
}
