import type { FlowResult } from "@/features/studio";
import { api } from "@/shared/api";
import { isVideoFile, mediaUrl, prepareUpload } from "@/shared/utils";

/** Some image models answer with PNG or WebP, which Instagram refuses: the browser saves the pictures again as JPEG. */
export async function ensureJpegs(results: readonly FlowResult[]): Promise<void> {
  await Promise.all(results.map(ensureJpeg));
}

async function ensureJpeg(result: FlowResult): Promise<void> {
  if (isVideoFile(result.file) || /\.jpe?g$/i.test(result.file)) return;
  const response: Response = await fetch(mediaUrl(result.file));
  if (!response.ok) return; // the check before posting says what is wrong
  const picture: Blob = await response.blob();
  const name: string = result.file.split("/").at(-1) ?? "picture";
  const { file } = await prepareUpload(new File([picture], name, { type: picture.type }));
  if (file.type !== "image/jpeg") return;
  await api<FlowResult>(`/api/results/${result.id}/media?file=${encodeURIComponent(result.file)}`, {
    method: "PUT",
    body: file,
    headers: { "Content-Type": "image/jpeg" },
  });
}
