import type { GeminiFile } from "./model/gemini-file";

/** The Files API is Google's own host: an AI Gateway only carries the model calls. */
const FILES_BASE = "https://generativelanguage.googleapis.com";
const POLL_MS = 2_000;
const MAX_POLLS = 20; // a Worker may make 50 requests per call on the free plan
/** Enough to follow gestures and cuts (the default is 1 frame a second), with a ceiling for long videos. */
const MAX_FPS = 5;
const MAX_FRAMES = 150;

/**
 * Videos for one Gemini request. Uploaded as raw bytes, not inline: base64 of a whole video would use far more CPU than a
 * Worker request has.
 */
export class GeminiVideoFiles {
  constructor(
    private apiKey: string,
    private http: typeof fetch,
    private wait: (ms: number) => Promise<void> = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  ) {}

  /** Uploads a video and waits until Gemini can read it. The caller removes it after use. */
  async upload(video: Uint8Array): Promise<GeminiFile> {
    const mimeType: string = videoType(video);
    const start: Response = await this.http(`${FILES_BASE}/upload/v1beta/files`, {
      method: "POST",
      headers: {
        "x-goog-api-key": this.apiKey,
        "Content-Type": "application/json",
        "X-Goog-Upload-Protocol": "resumable",
        "X-Goog-Upload-Command": "start",
        "X-Goog-Upload-Header-Content-Length": String(video.length),
        "X-Goog-Upload-Header-Content-Type": mimeType,
      },
      body: JSON.stringify({ file: { display_name: "reference" } }),
    });
    const uploadUrl: string | null = start.headers.get("x-goog-upload-url");
    if (!start.ok || !uploadUrl) throw new Error(`Gemini video upload: HTTP ${start.status}`);
    const sent: Response = await this.http(uploadUrl, {
      method: "POST",
      headers: { "X-Goog-Upload-Offset": "0", "X-Goog-Upload-Command": "upload, finalize" },
      body: video as Uint8Array<ArrayBuffer>,
    });
    if (!sent.ok) throw new Error(`Gemini video upload: HTTP ${sent.status}`);
    const { file }: { file?: GeminiFile } = (await sent.json()) as { file?: GeminiFile };
    if (!file?.name) throw new Error("Gemini video upload gave no file");
    try {
      return await this.ready(file);
    } catch (error) {
      await this.remove(file);
      throw error;
    }
  }

  /** Google deletes the file itself after 48 hours, so a failure here is not an error for the user. */
  async remove(file: GeminiFile): Promise<void> {
    await this.http(`${FILES_BASE}/v1beta/${file.name}`, {
      method: "DELETE",
      headers: { "x-goog-api-key": this.apiKey },
    }).catch(() => undefined);
  }

  private async ready(uploaded: GeminiFile): Promise<GeminiFile> {
    let file: GeminiFile = uploaded;
    for (let poll: number = 0; file.state === "PROCESSING" && poll < MAX_POLLS; poll++) {
      await this.wait(POLL_MS);
      const response: Response = await this.http(`${FILES_BASE}/v1beta/${uploaded.name}`, {
        headers: { "x-goog-api-key": this.apiKey },
      });
      if (!response.ok) throw new Error(`Gemini video check: HTTP ${response.status}`);
      file = (await response.json()) as GeminiFile;
    }
    if (file.state === "PROCESSING") throw new Error("Gemini is still preparing the video. Try again in a minute.");
    if (file.state === "FAILED" || !file.uri) throw new Error("Gemini could not read this video");
    return file;
  }
}

/** The request part that makes a model watch the file, with more frames a second for a short video. */
export function videoPart(file: GeminiFile): Record<string, unknown> {
  const seconds: number = Number.parseFloat(file.videoMetadata?.videoDuration ?? "") || 60;
  const fps: number = Math.min(MAX_FPS, Math.max(1, Math.floor(MAX_FRAMES / seconds)));
  return { file_data: { mime_type: file.mimeType ?? "video/mp4", file_uri: file.uri }, video_metadata: { fps } };
}

/** MOV files name the "qt  " brand after "ftyp"; everything else the app accepts is MP4. */
function videoType(bytes: Uint8Array): string {
  return String.fromCharCode(...bytes.subarray(4, 10)) === "ftypqt" ? "video/quicktime" : "video/mp4";
}
