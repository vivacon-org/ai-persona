const MAX_FRAME_DIM = 768;
const LOAD_TIMEOUT_MS = 10_000;
const SEEK_TIMEOUT_MS = 4_000;

/** Evenly spaced timestamps across a video (avoiding 0% and 100% fade frames). */
export function frameTimestamps(durationSec: number, count = 5): number[] {
  if (!Number.isFinite(durationSec) || durationSec <= 0 || count <= 1) return [0];
  const maxTime = Math.max(0, durationSec - 0.05);
  const seen = new Set<number>();
  const times: number[] = [];
  for (let i = 0; i < count; i++) {
    const timestamp = Math.min(maxTime, Math.max(0, Number((((i + 0.5) / count) * durationSec).toFixed(2))));
    if (!seen.has(timestamp)) {
      seen.add(timestamp);
      times.push(timestamp);
    }
  }
  return times.length ? times : [0];
}

function waitEvent(target: EventTarget, successEvent: string, errorEvent: string, timeoutMs: number): Promise<void> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      cleanup();
      reject(new Error(`Timed out waiting for ${successEvent}`));
    }, timeoutMs);
    const onSuccess = () => { cleanup(); resolve(); };
    const onError = () => { cleanup(); reject(new Error(`Video ${errorEvent}`)); };
    const cleanup = () => {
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
export async function extractVideoFrames(videoUrl: string, count = 5): Promise<{ frames: Blob[]; durationSec: number }> {
  const video = document.createElement("video");
  video.crossOrigin = "anonymous";
  video.muted = true;
  video.playsInline = true;
  video.preload = "auto";
  video.src = videoUrl;

  try {
    await waitEvent(video, "loadeddata", "error", LOAD_TIMEOUT_MS);
    const videoWidth = video.videoWidth;
    const videoHeight = video.videoHeight;
    if (!videoWidth || !videoHeight) throw new Error("Video has no dimensions");

    const scale = Math.min(1, MAX_FRAME_DIM / Math.max(videoWidth, videoHeight));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(videoWidth * scale));
    canvas.height = Math.max(1, Math.round(videoHeight * scale));
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Canvas 2D context unavailable");

    const times = frameTimestamps(video.duration, count);
    const frames: Blob[] = [];
    for (const timestamp of times) {
      if (Math.abs(video.currentTime - timestamp) > 0.01) {
        const seeked = waitEvent(video, "seeked", "error", SEEK_TIMEOUT_MS);
        video.currentTime = timestamp;
        await seeked;
      }
      context.drawImage(video, 0, 0, canvas.width, canvas.height);
      const blob = await new Promise<Blob>((resolve, reject) =>
        canvas.toBlob((result) => (result ? resolve(result) : reject(new Error("Frame JPEG failed"))), "image/jpeg", 0.8));
      frames.push(blob);
    }
    return { frames, durationSec: Number.isFinite(video.duration) ? video.duration : 0 };
  } finally {
    video.removeAttribute("src");
    video.load();
  }
}
