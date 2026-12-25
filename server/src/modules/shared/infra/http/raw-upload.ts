import type { Context } from "hono";
import { DomainError } from "@/modules/shared/domain/valueobject/domain-error";

// Files are sent as raw bytes: no form to parse, so a Worker spends almost no CPU whatever the size (free plan: 10 ms per
// request). app.ts refuses more than MAX_UPLOAD_BYTES from the header, before the body is read.

/** The content type without its parameters. */
export function uploadType({ req }: Context): string {
  return (req.header("content-type") ?? "").split(";")[0]?.trim().toLowerCase() ?? "";
}

/** ?w=&h= as measured by the browser; empty when it could not. */
export function uploadSize({ req }: Context): { width?: number; height?: number } {
  const [width, height]: [number, number] = [Number(req.query("w")), Number(req.query("h"))];
  return width > 0 && height > 0 ? { width, height } : {};
}

export async function uploadBytes({ req }: Context): Promise<Uint8Array> {
  const bytes: Uint8Array = new Uint8Array(await req.arrayBuffer());
  if (!bytes.length) throw new DomainError("No file in the upload");
  return bytes;
}
