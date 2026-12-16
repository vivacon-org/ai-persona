import { I18N_KEYS, tr } from "@/shared/i18n";
import { MAX_UPLOAD_BYTES, UPLOAD_TYPES } from "./media-item";

export async function prepareUpload(picked: File): Promise<{ file: File; width: number; height: number }> {
  // Some systems give no type for a video file: take it from the name, so it is never stored as a JPEG.
  const byName: "" | "video/mp4" | "video/quicktime" = /\.mp4$/i.test(picked.name)
    ? "video/mp4"
    : /\.mov$/i.test(picked.name)
      ? "video/quicktime"
      : "";
  const file: File = picked.type || !byName ? picked : new File([picked], picked.name, { type: byName });
  const video: boolean = file.type.startsWith("video/");
  if (video && !UPLOAD_TYPES[file.type]) throw new Error(tr(I18N_KEYS.USE_MP4_MOV_VIDEO, { value1: file.name }));
  const ready: { width: number; height: number; file: File } = video
    ? { file, ...(await videoSize(file).catch(() => ({ width: 0, height: 0 }))) }
    : await toJpeg(file).catch(() => ({ file, width: 0, height: 0 }));
  if (ready.file.size > MAX_UPLOAD_BYTES)
    throw new Error(
      tr(I18N_KEYS.MB_25_MB_MOST, {
        value1: file.name,
        value2: (ready.file.size / 1024 / 1024).toFixed(1),
      }),
    );
  return ready;
}

function videoSize(file: File): Promise<{ width: number; height: number }> {
  return new Promise((resolve, reject) => {
    const video: HTMLVideoElement = document.createElement("video");
    const url: string = URL.createObjectURL(file);
    const cleanup: () => void = () => URL.revokeObjectURL(url);
    if (!url.startsWith("blob:")) {
      cleanup();
      reject(new Error(tr(I18N_KEYS.CANNOT_READ_THE_VIDEO)));
      return;
    }
    video.preload = "metadata";
    video.onloadedmetadata = () => (cleanup(), resolve({ width: video.videoWidth, height: video.videoHeight }));
    video.onerror = () => (cleanup(), reject(new Error(tr(I18N_KEYS.CANNOT_READ_THE_VIDEO))));
    video.src = encodeURI(url);
  });
}

async function toJpeg(file: File): Promise<{ file: File; width: number; height: number }> {
  const bitmap: ImageBitmap = await createImageBitmap(file);
  const { width, height }: ImageBitmap = bitmap;
  if (file.type === "image/jpeg") {
    bitmap.close();
    return { file, width, height };
  }
  const canvas: HTMLCanvasElement = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context: CanvasRenderingContext2D = canvas.getContext("2d")!;
  // Use the shared white matte for transparent image areas in the exported JPEG.
  context.fillStyle = getComputedStyle(document.documentElement).getPropertyValue("--color-white").trim();
  context.fillRect(0, 0, width, height);
  context.drawImage(bitmap, 0, 0);
  bitmap.close();
  const blob: Blob = await new Promise<Blob>((resolve, reject) =>
    canvas.toBlob(
      (result) => (result ? resolve(result) : reject(new Error(tr(I18N_KEYS.JPEG_CONVERSION_FAILED)))),
      "image/jpeg",
      0.92,
    ),
  );
  return { file: new File([blob], file.name.replace(/\.\w+$/, "") + ".jpg", { type: "image/jpeg" }), width, height };
}
