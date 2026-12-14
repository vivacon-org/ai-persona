import { I18N_KEYS, tr } from "@/shared/i18n";
const MAX_FRAME_DIM: 768 = 768;
const LOAD_TIMEOUT_MS: 10000 = 10_000;
const SEEK_TIMEOUT_MS: 4000 = 4_000;

/** Evenly spaced timestamps across a video (avoiding 0% and 100% fade frames). */
export function frameTimestamps(durationSec: number, count = 5): number[] {
  if (!Number.isFinite(durationSec) || durationSec <= 0 || count <= 1) return [0];
  const maxTime: number = Math.max(0, durationSec - 0.05);
  const seen: Set<number> = new Set<number>();
  const times: number[] = [];
  for (let i: number = 0; i < count; i++) {
    const timestamp: number = Math.min(maxTime, Math.max(0, Number((((i + 0.5) / count) * durationSec).toFixed(2))));
    if (!seen.has(timestamp)) {
      seen.add(timestamp);
      times.push(timestamp);
    }
  }
  return times.length ? times : [0];
}

function waitEvent(target: EventTarget, successEvent: string, errorEvent: string, timeoutMs: number): Promise<void> {
  return new Promise((resolve, reject) => {
    const timer: number = window.setTimeout(() => {
      cleanup();
      reject(new Error(tr(I18N_KEYS.TIMED_OUT_WAITING, { value1: successEvent })));
    }, timeoutMs);
    const onSuccess: () => void = () => {
      cleanup();
      resolve();
    };
    const onError: () => void = () => {
      cleanup();
      reject(new Error(tr(I18N_KEYS.VIDEO_VALUE1, { value1: errorEvent })));
    };
    const cleanup: () => void = () => {
      clearTimeout(timer);
      target.removeEventListener(successEvent, onSuccess);
      target.removeEventListener(errorEvent, onError);
    };
    target.addEventListener(successEvent, onSuccess, { once: true });
    target.addEventListener(errorEvent, onError, { once: true });
  });
}

/**
 * Samples up to `count` JPEG frames from a video URL in the browser using <video> + <canvas>.
 * Returns empty frames if CORS or decoding fails so callers can fall back to the cover image.
 */
export async function extractVideoFrames(
  videoUrl: string,
  count = 5,
): Promise<{ frames: Blob[]; durationSec: number }> {
  const video: HTMLVideoElement = document.createElement("video");
  video.crossOrigin = "anonymous";
  video.muted = true;
  video.playsInline = true;
  video.preload = "auto";
  video.src = videoUrl;

  try {
    await waitEvent(video, "loadeddata", "error", LOAD_TIMEOUT_MS);
    const videoWidth: number = video.videoWidth;
    const videoHeight: number = video.videoHeight;
    if (!videoWidth || !videoHeight) throw new Error(tr(I18N_KEYS.VIDEO_HAS_NO_DIMENSIONS));

    const scale: number = Math.min(1, MAX_FRAME_DIM / Math.max(videoWidth, videoHeight));
    const canvas: HTMLCanvasElement = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(videoWidth * scale));
    canvas.height = Math.max(1, Math.round(videoHeight * scale));
    const context: CanvasRenderingContext2D | null = canvas.getContext("2d");
    if (!context) throw new Error(tr(I18N_KEYS.CANVAS_2D_CONTEXT_UNAVAILABLE));

    const times: number[] = frameTimestamps(video.duration, count);
    const frames: Blob[] = [];
    for (const timestamp of times) {
      if (Math.abs(video.currentTime - timestamp) > 0.01) {
        const seeked: Promise<void> = waitEvent(video, "seeked", "error", SEEK_TIMEOUT_MS);
        video.currentTime = timestamp;
        await seeked;
      }
      context.drawImage(video, 0, 0, canvas.width, canvas.height);
      const blob: Blob = await new Promise<Blob>((resolve, reject) =>
        canvas.toBlob(
          (result) => (result ? resolve(result) : reject(new Error(tr(I18N_KEYS.FRAME_JPEG_FAILED)))),
          "image/jpeg",
          0.8,
        ),
      );
      frames.push(blob);
    }
    return { frames, durationSec: Number.isFinite(video.duration) ? video.duration : 0 };
  } finally {
    video.removeAttribute("src");
    video.load();
  }
}
