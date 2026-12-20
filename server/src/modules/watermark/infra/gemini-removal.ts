import { existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, extname, join } from "node:path";
import { deflateSync } from "node:zlib";
import type { JsonObject } from "@/modules/shared/domain/valueobject/json-value";
import type { AntigravityRemovalResult } from "./model/antigravity-removal-result";
import { safeRm, spawnBin, whichBin } from "./bin";
import type { WatermarkMediaKind } from "@/modules/watermark/domain/types";

export type GeminiRemovalOpts = {
  sourcePath: string;
  kind: WatermarkMediaKind;
  outputPath: string;
  apiKey: string;
  model: string;
  frameSize: { width: number; height: number } | null;
  signal: AbortSignal;
  onPhase: (phase: string) => void;
  onLog: (line: string) => void;
  onOutputReady?: () => void;
  validateOutput: (candidatePath: string) => boolean;
};

type DetectedBox = {
  ymin: number;
  xmin: number;
  ymax: number;
  xmax: number;
  label: string;
  translucent: boolean;
};

type DetectionPayload = {
  detected: boolean;
  boxes: DetectedBox[];
};

const FALLBACK_MODELS: string[] = ["gemini-3.5-flash", "gemini-3.5-flash-lite", "gemini-3.8-flash"];
const IMAGE_EXTENSIONS: Set<string> = new Set([".png", ".jpg", ".jpeg", ".webp"]);

function runFfmpegCapture(ffmpeg: string, args: string[], signal: AbortSignal): Promise<Buffer> {
  return new Promise((resolveRun, rejectRun) => {
    const proc: import("node:child_process").ChildProcess = spawnBin(ffmpeg, args, {
      windowsHide: true,
      stdio: ["ignore", "pipe", "pipe"],
    });
    const chunks: Buffer[] = [];
    let stderr: string = "";
    proc.stdout?.on("data", (chunk: Buffer) => chunks.push(chunk));
    proc.stderr?.on("data", (chunk) => {
      stderr += String(chunk);
    });
    const onAbort: () => void = () => {
      try {
        proc.kill("SIGKILL");
      } catch {}
    };
    signal.addEventListener("abort", onAbort, { once: true });
    proc.on("error", (error) => {
      signal.removeEventListener("abort", onAbort);
      rejectRun(error);
    });
    proc.on("exit", (code) => {
      signal.removeEventListener("abort", onAbort);
      if (signal.aborted) return rejectRun(new Error("Cancelled"));
      if (code === 0) return resolveRun(Buffer.concat(chunks));
      const tail: string = stderr
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter(Boolean)
        .slice(-3)
        .join(" ");
      rejectRun(new Error(tail || `FFmpeg failed with exit code ${code}`));
    });
  });
}

function crc32(buf: Buffer): number {
  let c: number = 0xffffffff;
  for (let i: number = 0; i < buf.length; i++) {
    c ^= buf[i]!;
    for (let k: number = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type: string, data: Buffer): Buffer {
  const len: Buffer = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const t: Buffer = Buffer.from(type, "ascii");
  const crc: Buffer = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([t, data])), 0);
  return Buffer.concat([len, t, data, crc]);
}

function writeGrayPng(filePath: string, width: number, height: number, pixels: Uint8Array): void {
  const ihdr: Buffer = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 0;
  const raw: Buffer = Buffer.alloc((width + 1) * height);
  for (let y: number = 0; y < height; y++) {
    raw[y * (width + 1)] = 0;
    for (let x: number = 0; x < width; x++) raw[y * (width + 1) + 1 + x] = pixels[y * width + x] ?? 0;
  }
  const png: Buffer = Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk("IHDR", ihdr),
    pngChunk("IDAT", deflateSync(raw)),
    pngChunk("IEND", Buffer.alloc(0)),
  ]);
  writeFileSync(filePath, png);
}

/**
 * Estimates a per-pixel alpha map (0..255) for a translucent white watermark inside `box`
 * by comparing each pixel against a smooth border-interpolated background across sampled frames.
 */
async function estimateTranslucentAlpha(
  ffmpeg: string,
  sourcePath: string,
  kind: WatermarkMediaKind,
  box: { x: number; y: number; w: number; h: number },
  signal: AbortSignal,
): Promise<{ alpha: Uint8Array; ring: Uint8Array } | null> {
  const sampleCount: number = kind === "video" ? 8 : 1;
  const frames: Buffer[] = [];
  for (let i: number = 0; i < sampleCount; i++) {
    const ssArgs: string[] = kind === "video" ? ["-ss", String((i * 1.05 + 0.25).toFixed(2))] : [];
    const raw: Buffer = await runFfmpegCapture(
      ffmpeg,
      [
        "-nostdin",
        "-v",
        "error",
        ...ssArgs,
        "-i",
        sourcePath,
        "-frames:v",
        "1",
        "-vf",
        `crop=${box.w}:${box.h}:${box.x}:${box.y}:exact=1`,
        "-f",
        "rawvideo",
        "-pix_fmt",
        "rgb24",
        "pipe:1",
      ],
      signal,
    );
    if (raw.length >= box.w * box.h * 3) frames.push(raw);
  }
  if (!frames.length) return null;

  const w: number = box.w;
  const h: number = box.h;
  const perFrameAlpha: Float32Array[] = frames.map(() => new Float32Array(w * h));

  for (let f: number = 0; f < frames.length; f++) {
    const frame: Buffer = frames[f]!;
    const out: Float32Array = perFrameAlpha[f]!;
    for (let y: number = 2; y < h - 2; y++) {
      const ly: number = y / (h - 1);
      for (let x: number = 2; x < w - 2; x++) {
        const lx: number = x / (w - 1);
        const pxIdx: number = (y * w + x) * 3;
        let alphaSum: number = 0;
        let validChannels: number = 0;
        for (let c: number = 0; c < 3; c++) {
          const left: number = (frame[(y * w + 0) * 3 + c]! + frame[(y * w + 1) * 3 + c]!) * 0.5;
          const right: number = (frame[(y * w + w - 1) * 3 + c]! + frame[(y * w + w - 2) * 3 + c]!) * 0.5;
          const top: number = (frame[(0 * w + x) * 3 + c]! + frame[(1 * w + x) * 3 + c]!) * 0.5;
          const bot: number = (frame[((h - 1) * w + x) * 3 + c]! + frame[((h - 2) * w + x) * 3 + c]!) * 0.5;
          const bg: number = (left * (1 - lx) + right * lx + top * (1 - ly) + bot * ly) * 0.5;
          const denom: number = 255 - bg;
          if (denom > 28) {
            const a: number = (frame[pxIdx + c]! - bg) / denom;
            alphaSum += Math.max(0, Math.min(0.65, a));
            validChannels++;
          }
        }
        if (validChannels > 0) out[y * w + x] = alphaSum / validChannels;
      }
    }
  }

  // Temporal median across frames to reject moving background grain.
  const medianAlpha: Float32Array = new Float32Array(w * h);
  const vals: number[] = new Array<number>(frames.length);
  const mid: number = Math.floor(frames.length / 2);
  for (let i: number = 0; i < w * h; i++) {
    for (let f: number = 0; f < frames.length; f++) vals[f] = perFrameAlpha[f]![i]!;
    vals.sort((a, b) => a - b);
    medianAlpha[i] = frames.length % 2 === 1 ? vals[mid]! : (vals[mid - 1]! + vals[mid]!) * 0.5;
  }

  // Spatial 3x3 Gaussian smooth so alpha is noise-free.
  const mask: Uint8Array = new Uint8Array(w * h);
  let activeCount: number = 0;
  for (let y: number = 1; y < h - 1; y++) {
    for (let x: number = 1; x < w - 1; x++) {
      const smoothed: number =
        (medianAlpha[(y - 1) * w + (x - 1)]! +
          medianAlpha[(y - 1) * w + x]! * 2 +
          medianAlpha[(y - 1) * w + (x + 1)]! +
          medianAlpha[y * w + (x - 1)]! * 2 +
          medianAlpha[y * w + x]! * 4 +
          medianAlpha[y * w + (x + 1)]! * 2 +
          medianAlpha[(y + 1) * w + (x - 1)]! +
          medianAlpha[(y + 1) * w + x]! * 2 +
          medianAlpha[(y + 1) * w + (x + 1)]!) /
        16;
      if (smoothed >= 0.025) {
        mask[y * w + x] = Math.min(180, Math.round(smoothed * 255));
        activeCount++;
      }
    }
  }
  if (activeCount < 16) return null;

  // Build a 3px perimeter ring mask around the icon edge (including outer yuv420p fringe) for maskedmerge smoothing.
  const ringRaw: Uint8Array = new Uint8Array(w * h);
  for (let y: number = 0; y < h; y++) {
    for (let x: number = 0; x < w; x++) {
      const val: number = mask[y * w + x]!;
      let nearEdge: boolean = val > 0 && val < 120;
      if (!nearEdge && val === 0) {
        for (let dy: number = -3; dy <= 3 && !nearEdge; dy++) {
          for (let dx: number = -3; dx <= 3; dx++) {
            const ny: number = y + dy;
            const nx: number = x + dx;
            if (ny >= 0 && ny < h && nx >= 0 && nx < w && mask[ny * w + nx]! > 0) {
              nearEdge = true;
              break;
            }
          }
        }
      }
      ringRaw[y * w + x] = nearEdge ? 255 : 0;
    }
  }
  // Soften the ring mask with a 5x5 average so maskedmerge transitions invisibly.
  const ring: Uint8Array = new Uint8Array(w * h);
  for (let y: number = 2; y < h - 2; y++) {
    for (let x: number = 2; x < w - 2; x++) {
      let sum: number = 0;
      for (let dy: number = -2; dy <= 2; dy++) {
        for (let dx: number = -2; dx <= 2; dx++) sum += ringRaw[(y + dy) * w + (x + dx)]!;
      }
      ring[y * w + x] = Math.round(sum / 25);
    }
  }
  return { alpha: mask, ring };
}

function runFfmpeg(ffmpeg: string, args: string[], signal: AbortSignal): Promise<void> {
  return new Promise((resolveRun, rejectRun) => {
    const proc: import("node:child_process").ChildProcess = spawnBin(ffmpeg, args, {
      windowsHide: true,
      stdio: ["ignore", "ignore", "pipe"],
    });
    let stderr: string = "";
    proc.stderr?.on("data", (chunk) => {
      stderr += String(chunk);
    });
    const onAbort: () => void = () => {
      try {
        proc.kill("SIGKILL");
      } catch {}
    };
    signal.addEventListener("abort", onAbort, { once: true });
    proc.on("error", (error) => {
      signal.removeEventListener("abort", onAbort);
      rejectRun(error);
    });
    proc.on("exit", (code) => {
      signal.removeEventListener("abort", onAbort);
      if (signal.aborted) return rejectRun(new Error("Cancelled"));
      if (code === 0) return resolveRun();
      const tail: string = stderr
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter(Boolean)
        .slice(-3)
        .join(" ");
      rejectRun(new Error(tail || `FFmpeg failed with exit code ${code}`));
    });
  });
}

async function extractAnalysisFrame(
  ffmpeg: string,
  sourcePath: string,
  kind: WatermarkMediaKind,
  tempDir: string,
  signal: AbortSignal,
): Promise<{ path: string; mime: string }> {
  if (kind === "image") {
    const ext: string = extname(sourcePath).toLowerCase();
    const mime: string = ext === ".png" ? "image/png" : ext === ".webp" ? "image/webp" : "image/jpeg";
    return { path: sourcePath, mime };
  }
  const framePath: string = join(tempDir, "frame.jpg");
  await runFfmpeg(
    ffmpeg,
    ["-nostdin", "-v", "error", "-y", "-ss", "1.0", "-i", sourcePath, "-frames:v", "1", "-q:v", "2", framePath],
    signal,
  );
  return { path: framePath, mime: "image/jpeg" };
}

async function detectBoxesWithGemini(
  apiKey: string,
  preferredModel: string,
  imageBytes: Buffer,
  mimeType: string,
  frameSize: { width: number; height: number } | null,
  signal: AbortSignal,
): Promise<DetectionPayload> {
  const models: string[] = Array.from(
    new Set([preferredModel, ...FALLBACK_MODELS].filter((m) => m && /^gemini-/i.test(m))),
  );
  const dimHint: string = frameSize ? `Image dimensions are ${frameSize.width}x${frameSize.height}. ` : "";
  const prompt: string =
    `${dimHint}Locate every visible watermark, logo, or text overlay (such as Gemini sparkle, Veo, Sora, TikTok, or corner branding). ` +
    `Return JSON with "detected" (boolean) and "boxes" (array of bounding boxes using normalized 0-1000 coordinates: ` +
    `ymin, xmin, ymax, xmax, a short label, and "translucent" boolean: true if semi-transparent/see-through like a white/glass icon, false if solid/opaque). ` +
    `Be tight and accurate around each watermark.`;

  const schema: JsonObject = {
    type: "OBJECT",
    properties: {
      detected: { type: "BOOLEAN" },
      boxes: {
        type: "ARRAY",
        items: {
          type: "OBJECT",
          properties: {
            ymin: { type: "NUMBER" },
            xmin: { type: "NUMBER" },
            ymax: { type: "NUMBER" },
            xmax: { type: "NUMBER" },
            label: { type: "STRING" },
            translucent: { type: "BOOLEAN" },
          },
          required: ["ymin", "xmin", "ymax", "xmax", "label", "translucent"],
        },
      },
    },
    required: ["detected", "boxes"],
  };

  let lastError: Error | null = null;
  for (const model of models) {
    let res: Response;
    try {
      res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
          signal: AbortSignal.any([signal, AbortSignal.timeout(25_000)]),
          body: JSON.stringify({
            contents: [
              {
                role: "user",
                parts: [
                  { text: prompt },
                  { inline_data: { mime_type: mimeType, data: imageBytes.toString("base64") } },
                ],
              },
            ],
            generationConfig: {
              responseMimeType: "application/json",
              responseSchema: schema,
              temperature: 0.1,
            },
          }),
        },
      );
    } catch (error) {
      if (signal.aborted) throw error;
      lastError = error instanceof Error ? error : new Error(String(error));
      continue;
    }

    const json: {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
      error?: { message?: string };
    } = (await res.json().catch(() => ({}))) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
      error?: { message?: string };
    };
    if (!res.ok) {
      lastError = new Error(`Gemini ${model} HTTP ${res.status}: ${json.error?.message ?? ""}`);
      if (res.status === 404 || res.status === 429 || res.status >= 500) continue;
      throw lastError;
    }
    const text: string = json.candidates?.[0]?.content?.parts?.[0]?.text ?? "";
    if (!text) {
      lastError = new Error(`Gemini ${model} returned an empty response.`);
      continue;
    }
    return JSON.parse(text) as DetectionPayload;
  }
  throw lastError ?? new Error("Gemini API watermark detection failed.");
}

function toBoxes(
  boxes: DetectedBox[],
  width: number,
  height: number,
): Array<{ x: number; y: number; w: number; h: number; label: string; translucent: boolean }> {
  const out: Array<{ x: number; y: number; w: number; h: number; label: string; translucent: boolean }> = [];
  for (const box of boxes) {
    const translucent: boolean = Boolean(box.translucent);
    const pad: number = translucent
      ? Math.max(8, Math.round(Math.min(width, height) * 0.008))
      : Math.max(3, Math.round(Math.min(width, height) * 0.003));
    const rawX: number = Math.round((Math.max(0, Math.min(1000, box.xmin)) / 1000) * width) - pad;
    const rawY: number = Math.round((Math.max(0, Math.min(1000, box.ymin)) / 1000) * height) - pad;
    const rawX2: number = Math.round((Math.max(0, Math.min(1000, box.xmax)) / 1000) * width) + pad;
    const rawY2: number = Math.round((Math.max(0, Math.min(1000, box.ymax)) / 1000) * height) + pad;
    const x: number = Math.max(1, Math.min(width - 3, rawX));
    const y: number = Math.max(1, Math.min(height - 3, rawY));
    const w: number = Math.max(2, Math.min(width - x - 1, rawX2 - x));
    const h: number = Math.max(2, Math.min(height - y - 1, rawY2 - y));
    if (w >= 2 && h >= 2) out.push({ x, y, w, h, label: box.label, translucent });
  }
  return out;
}

function buildRepairMjs(
  filters: Array<{ x: number; y: number; w: number; h: number }>,
  sourceExt: string,
  candidateName: string,
): string {
  const vf: string = filters.map((f) => `delogo=x=${f.x}:y=${f.y}:w=${f.w}:h=${f.h}`).join(",");
  const isImage: boolean = IMAGE_EXTENSIONS.has(sourceExt.toLowerCase());
  const encodeArgs: string[] = isImage
    ? ["-nostdin", "-v", "error", "-y", "-i", `source${sourceExt}`, "-vf", vf, candidateName]
    : [
        "-nostdin",
        "-v",
        "error",
        "-y",
        "-i",
        `source${sourceExt}`,
        "-vf",
        `${vf},format=yuv420p`,
        "-c:v",
        "libx264",
        "-crf",
        "16",
        "-preset",
        "medium",
        "-c:a",
        "copy",
        candidateName,
      ];
  return `import { spawnSync } from "node:child_process";\nimport { dirname } from "node:path";\nimport { fileURLToPath } from "node:url";\n\nconst cwd = dirname(fileURLToPath(import.meta.url));\nconst res = spawnSync(process.env.FFMPEG_PATH || "ffmpeg", ${JSON.stringify(encodeArgs)}, { cwd, stdio: "inherit" });\nif (res.status !== 0) process.exit(res.status ?? 1);\n`;
}

/**
 * Detects watermark bounding boxes using the Google AI (Gemini) REST API on a sampled frame,
 * then removes them with FFmpeg delogo. Works without the local Antigravity CLI (agy).
 */
export async function runGeminiApiRemoval(options: GeminiRemovalOpts): Promise<AntigravityRemovalResult> {
  const apiKey: string = options.apiKey.trim();
  if (!apiKey) throw new Error("GEMINI_API_KEY / ANTIGRAVITY_API_KEY is not set.");
  const ffmpeg: string | null = whichBin("ffmpeg");
  if (!ffmpeg) throw new Error("FFmpeg was not found.");

  const tempDir: string = mkdtempSync(join(tmpdir(), "aip-wm-gem-"));
  try {
    options.onPhase("Extracting frame for Gemini watermark detection");
    options.onLog("PHASE Extracting frame for Gemini watermark detection");
    const frame: { path: string; mime: string } = await extractAnalysisFrame(
      ffmpeg,
      options.sourcePath,
      options.kind,
      tempDir,
      options.signal,
    );

    options.onPhase("Detecting watermark via Gemini API");
    options.onLog("PHASE Detecting watermark via Gemini API");
    const detection: DetectionPayload = await detectBoxesWithGemini(
      apiKey,
      options.model,
      readFileSync(frame.path),
      frame.mime,
      options.frameSize,
      options.signal,
    );
    if (!detection.detected || !detection.boxes.length) {
      throw new Error("Gemini API did not detect any visible watermark in this media.");
    }

    const width: number = options.frameSize?.width ?? 1080;
    const height: number = options.frameSize?.height ?? 1920;
    const boxes: Array<{ x: number; y: number; w: number; h: number; label: string; translucent: boolean }> = toBoxes(
      detection.boxes,
      width,
      height,
    );
    if (!boxes.length) throw new Error("Gemini API returned empty watermark coordinates.");

    options.onLog(
      `Gemini detected ${boxes.length} watermark region(s): ${boxes.map((f) => `${f.label}(${f.translucent ? "translucent" : "opaque"})@${f.x},${f.y},${f.w}x${f.h}`).join("; ")}`,
    );

    const ext: string = extname(options.outputPath).toLowerCase() || (options.kind === "video" ? ".mp4" : ".png");
    const isImage: boolean = options.kind === "image" || IMAGE_EXTENSIONS.has(ext);
    mkdirSync(dirname(options.outputPath), { recursive: true });
    const partialOut: string = join(dirname(options.outputPath), `.${basename(options.outputPath)}.partial${ext}`);

    const firstBox: { x: number; y: number; w: number; h: number; label: string; translucent: boolean } = boxes[0]!;
    let usedUnblend: boolean = false;
    if (boxes.length === 1 && firstBox.translucent) {
      options.onPhase("Estimating translucent alpha mask for inverse unblending");
      options.onLog("PHASE Estimating translucent alpha mask for inverse unblending");
      const masks: { alpha: Uint8Array; ring: Uint8Array } | null = await estimateTranslucentAlpha(
        ffmpeg,
        options.sourcePath,
        options.kind,
        firstBox,
        options.signal,
      );
      if (masks) {
        usedUnblend = true;
        const maskPath: string = join(tempDir, "alpha-mask.png");
        const ringPath: string = join(tempDir, "ring-mask.png");
        writeGrayPng(maskPath, firstBox.w, firstBox.h, masks.alpha);
        writeGrayPng(ringPath, firstBox.w, firstBox.h, masks.ring);
        options.onPhase("Removing watermark via inverse-alpha unblending");
        options.onLog("PHASE Removing watermark via inverse-alpha unblending");
        const expr: string = "clip((A-(B/255)*255)/max(0.25,1-B/255),0,255)";
        const blendSuffix: string = isImage ? "" : ":shortest=1";
        const outFmt: string = isImage ? "" : ",format=yuv420p";
        const edgeFilter: string = isImage ? "median=radius=2" : "gblur=sigma=3.2";
        const filterComplex: string =
          `[0:v]split=2[base][src];` +
          `[src]crop=${firstBox.w}:${firstBox.h}:${firstBox.x}:${firstBox.y}:exact=1,format=gbrp[roi];` +
          `[1:v]format=gbrp[m];` +
          `[roi][m]blend=c0_expr='${expr}':c1_expr='${expr}':c2_expr='${expr}'${blendSuffix}[unblended];` +
          `[unblended]split=2[ub_a][ub_b];` +
          `[ub_b]${edgeFilter}[soft];` +
          `[2:v]format=gbrp[ring];` +
          `[ub_a][soft][ring]maskedmerge[fixed];` +
          `[base][fixed]overlay=${firstBox.x}:${firstBox.y}:shortest=1${outFmt}[vout]`;
        const unblendArgs: string[] = ["-nostdin", "-v", "error", "-y", "-i", options.sourcePath];
        if (!isImage) unblendArgs.push("-loop", "1");
        unblendArgs.push("-i", maskPath);
        if (!isImage) unblendArgs.push("-loop", "1");
        unblendArgs.push("-i", ringPath, "-filter_complex", filterComplex, "-map", "[vout]");
        if (isImage) {
          unblendArgs.push(partialOut);
        } else {
          unblendArgs.push(
            "-map",
            "0:a?",
            "-c:v",
            "libx264",
            "-crf",
            "16",
            "-preset",
            "medium",
            "-c:a",
            "copy",
            "-movflags",
            "+faststart",
            partialOut,
          );
        }
        await runFfmpeg(ffmpeg, unblendArgs, options.signal);
      }
    }

    if (!usedUnblend) {
      options.onPhase("Removing watermark with FFmpeg delogo");
      options.onLog("PHASE Removing watermark with FFmpeg delogo");
      const vf: string = boxes.map((f) => `delogo=x=${f.x}:y=${f.y}:w=${f.w}:h=${f.h}`).join(",");
      const args: string[] = isImage
        ? ["-nostdin", "-v", "error", "-y", "-i", options.sourcePath, "-vf", vf, partialOut]
        : [
            "-nostdin",
            "-v",
            "error",
            "-y",
            "-i",
            options.sourcePath,
            "-vf",
            `${vf},format=yuv420p`,
            "-c:v",
            "libx264",
            "-crf",
            "16",
            "-preset",
            "medium",
            "-c:a",
            "copy",
            "-movflags",
            "+faststart",
            partialOut,
          ];
      await runFfmpeg(ffmpeg, args, options.signal);
    }

    if (!existsSync(partialOut) || statSync(partialOut).size === 0 || !options.validateOutput(partialOut)) {
      throw new Error(`The repaired ${options.kind} did not match the original dimensions or could not be decoded.`);
    }
    renameSync(partialOut, options.outputPath);
    options.onOutputReady?.();

    const sourceExt: string = extname(options.sourcePath).toLowerCase() || ext;
    const candidateName: string = options.kind === "video" ? "candidate.mp4" : `candidate${ext}`;
    return {
      agentSummary: `Gemini API (${boxes.map((f) => f.label).join(", ")}) + FFmpeg ${usedUnblend ? "unblend" : "delogo"}`,
      repairScript: buildRepairMjs(boxes, sourceExt, candidateName),
      sourceExt,
      candidateName,
    };
  } finally {
    safeRm(tempDir);
  }
}
