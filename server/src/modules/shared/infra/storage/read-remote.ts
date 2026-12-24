/** The bytes of a download, refused when it failed or is over `maxBytes` (checked from the header first, before reading). */
export async function readRemote(response: Response, maxBytes: number = Infinity): Promise<Uint8Array<ArrayBuffer>> {
  if (!response.ok) throw new Error(`Download failed: HTTP ${response.status}`);
  if (Number(response.headers.get("content-length")) > maxBytes) {
    await response.body?.cancel();
    throw new Error("Download failed: the file is too large");
  }
  const bytes: Uint8Array<ArrayBuffer> = new Uint8Array(await response.arrayBuffer());
  if (bytes.length > maxBytes) throw new Error("Download failed: the file is too large");
  return bytes;
}
