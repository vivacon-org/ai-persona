import { prepareUpload } from "@/shared/utils";
import { api } from "./api";

/** Uploads one picture (as JPEG) or video as raw bytes: the server stores it without parsing a form. query: more for the address. */
export async function uploadMedia<Saved>(
  path: string,
  picked: File,
  query: Record<string, string> = {},
): Promise<Saved> {
  const { file, width, height } = await prepareUpload(picked);
  const search: URLSearchParams = new URLSearchParams({ w: String(width), h: String(height), ...query });
  return api<Saved>(`${path}?${search}`, {
    method: "POST",
    body: file,
    headers: { "Content-Type": file.type || "image/jpeg" },
  });
}
