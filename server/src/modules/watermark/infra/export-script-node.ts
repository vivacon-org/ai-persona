import type { AutoExportScriptResult } from "./model/auto-export-script-result";
import type { PreparedWatermarkScript } from "./model/prepared-watermark-script";
import type { MediaProbe } from "./model/media-probe";
import type { CalibratedWatermarkProfile } from "./model/calibrated-watermark-profile";
import { spawn, spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, writeFileSync } from "node:fs";
import { extname, join } from "node:path";
import { deflateSync } from "node:zlib";
import { safeRm, whichBin } from "./bin";
import { DEFAULT_REPO_ROOT, registerExportedWatermarkScript } from "./custom-scripts-node";
import { checkCustomWatermarkScript } from "./custom-runner-node";
import type { WatermarkMediaKind } from "@/modules/watermark/domain/types";

export type AnchorKind = "bottom-right" | "bottom-left" | "top-right" | "top-left" | "relative";
export type RemovalEngineMode = "unblend" | "delogo" | "ai-repair";

function probeSimple(filePath: string): MediaProbe | null {
  const ffprobe: string | null = whichBin("ffprobe");
  if (!ffprobe) return null;
  const res: import("node:child_process").SpawnSyncReturns<string> = spawnSync(
    ffprobe,
    [
      "-v",
      "error",
      "-select_streams",
      "v:0",
      "-show_entries",
      "stream=width,height,duration:format=duration",
      "-of",
      "json",
      filePath,
    ],
    { encoding: "utf8", timeout: 15_000, windowsHide: true },
  );
  if (res.status !== 0 || !res.stdout) return null;
  try {
    const data: {
      streams?: Array<{ width?: number; height?: number; duration?: string }>;
      format?: { duration?: string };
    } = JSON.parse(res.stdout) as {
      streams?: Array<{ width?: number; height?: number; duration?: string }>;
      format?: { duration?: string };
    };
    const s: { width?: number; height?: number; duration?: string } | undefined = data.streams?.[0];
    if (!s?.width || !s?.height) return null;
    const rawDur: string | undefined = s.duration ?? data.format?.duration;
    const dur: number | null = rawDur && Number.isFinite(Number(rawDur)) && Number(rawDur) > 0 ? Number(rawDur) : null;
    return { width: Number(s.width), height: Number(s.height), durationSec: dur };
  } catch {
    return null;
  }
}

function extractRgbFrame(
  ffmpeg: string,
  filePath: string,
  timestampSec: number | null,
  vf: string,
  expectedBytes: number,
): Uint8Array | null {
  const args: string[] = ["-nostdin", "-v", "error"];
  if (timestampSec !== null && timestampSec > 0) {
    args.push("-ss", timestampSec.toFixed(3));
  }
  args.push("-i", filePath, "-frames:v", "1");
  if (vf) args.push("-vf", vf);
  args.push("-f", "rawvideo", "-pix_fmt", "rgb24", "pipe:1");
  const res: import("node:child_process").SpawnSyncReturns<NonSharedBuffer> = spawnSync(ffmpeg, args, {
    maxBuffer: Math.max(expectedBytes + 4096, 32 * 1024 * 1024),
    timeout: 25_000,
    windowsHide: true,
  });
  if (res.status !== 0 || !res.stdout || res.stdout.length < expectedBytes) return null;
  return new Uint8Array(res.stdout.buffer, res.stdout.byteOffset, expectedBytes);
}

function sampleTimestamps(kind: WatermarkMediaKind, durationSec: number | null, maxSamples = 5): Array<number | null> {
  if (kind === "image" || !durationSec || durationSec < 0.35) return [null];
  const count: number = Math.min(maxSamples, Math.max(2, Math.floor(durationSec * 1.5)));
  const out: number[] = [];
  for (let i: number = 0; i < count; i++) {
    const frac: number = count === 1 ? 0.5 : 0.1 + (0.8 * i) / (count - 1);
    out.push(Math.max(0, Math.min(durationSec - 0.05, durationSec * frac)));
  }
  return out;
}

function medianOf(values: number[]): number {
  if (!values.length) return 0;
  values.sort((a, b) => a - b);
  const mid: number = values.length >> 1;
  return values.length % 2 === 1 ? values[mid]! : 0.5 * (values[mid - 1]! + values[mid]!);
}

function percentileOf(values: Float32Array | number[], p: number): number {
  const arr: number[] = Array.from(values).sort((a, b) => a - b);
  if (!arr.length) return 0;
  const idx: number = Math.min(arr.length - 1, Math.max(0, Math.floor(p * (arr.length - 1))));
  return arr[idx]!;
}

function lumaOf(r: number, g: number, b: number): number {
  return 0.299 * r + 0.587 * g + 0.114 * b;
}

function detectCoarseBoundingBox(
  diffMap: Float32Array,
  w: number,
  h: number,
): { x: number; y: number; w: number; h: number } | null {
  const bgP90: number = percentileOf(diffMap, 0.9);
  const thr: number = Math.max(10, bgP90 * 3.0 + 4);
  const raw: Uint8Array<ArrayBuffer> = new Uint8Array(w * h);
  for (let i: number = 0; i < w * h; i++) {
    if (diffMap[i]! >= thr) raw[i] = 1;
  }

  // Remove isolated 1px compression speckles.
  const clean: Uint8Array<ArrayBuffer> = new Uint8Array(w * h);
  for (let y: number = 0; y < h; y++) {
    for (let x: number = 0; x < w; x++) {
      const idx: number = y * w + x;
      if (!raw[idx]) continue;
      let neighbors: number = 0;
      for (let dy: number = -1; dy <= 1; dy++) {
        const ny: number = y + dy;
        if (ny < 0 || ny >= h) continue;
        for (let dx: number = -1; dx <= 1; dx++) {
          const nx: number = x + dx;
          if (nx < 0 || nx >= w || (dx === 0 && dy === 0)) continue;
          if (raw[ny * w + nx]) neighbors++;
        }
      }
      if (neighbors >= 2) clean[idx] = 1;
    }
  }

  // Dilate slightly so separate glyphs of a wordmark ("Veo", "Sora", icon + text) merge into one component.
  const rad: number = Math.max(2, Math.min(6, Math.round(Math.min(w, h) * 0.02)));
  const dilated: Uint8Array<ArrayBuffer> = new Uint8Array(w * h);
  for (let y: number = 0; y < h; y++) {
    for (let x: number = 0; x < w; x++) {
      if (!clean[y * w + x]) continue;
      const y0: number = Math.max(0, y - rad);
      const y1: number = Math.min(h - 1, y + rad);
      const x0: number = Math.max(0, x - rad);
      const x1: number = Math.min(w - 1, x + rad);
      for (let yy: number = y0; yy <= y1; yy++) {
        for (let xx: number = x0; xx <= x1; xx++) {
          dilated[yy * w + xx] = 1;
        }
      }
    }
  }

  const visited: Uint8Array<ArrayBuffer> = new Uint8Array(w * h);
  const queue: Int32Array<ArrayBuffer> = new Int32Array(w * h);
  let bestScore: number = 0;
  let bestBox: { x0: number; y0: number; x1: number; y1: number; count: number } | null = null;

  for (let start: number = 0; start < w * h; start++) {
    if (!dilated[start] || visited[start]) continue;
    let head: number = 0;
    let tail: number = 0;
    queue[tail++] = start;
    visited[start] = 1;
    let x0: number = w;
    let y0: number = h;
    let x1: number = -1;
    let y1: number = -1;
    let score: number = 0;
    let count: number = 0;

    while (head < tail) {
      const idx: number = queue[head++]!;
      const x: number = idx % w;
      const y: number = (idx / w) | 0;
      if (clean[idx]) {
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
        score += diffMap[idx]!;
        count++;
      }
      const neighbors: number[] = [
        x > 0 ? idx - 1 : -1,
        x + 1 < w ? idx + 1 : -1,
        y > 0 ? idx - w : -1,
        y + 1 < h ? idx + w : -1,
      ];
      for (const n of neighbors) {
        if (n >= 0 && dilated[n] && !visited[n]) {
          visited[n] = 1;
          queue[tail++] = n;
        }
      }
    }

    if (count >= 6 && score > bestScore && x1 >= x0 && y1 >= y0) {
      bestScore = score;
      bestBox = { x0, y0, x1, y1, count };
    }
  }

  if (!bestBox) return null;
  const bw: number = bestBox.x1 - bestBox.x0 + 1;
  const bh: number = bestBox.y1 - bestBox.y0 + 1;
  if ((bw * bh) / (w * h) > 0.24) return null;
  return { x: bestBox.x0, y: bestBox.y0, w: bw, h: bh };
}

function chooseAnchor(box: { x: number; y: number; w: number; h: number }, W: number, H: number): AnchorKind {
  const mLeft: number = box.x;
  const mRight: number = W - (box.x + box.w);
  const mTop: number = box.y;
  const mBottom: number = H - (box.y + box.h);
  const nearRight: boolean = mRight <= W * 0.28 && mRight <= mLeft;
  const nearLeft: boolean = mLeft <= W * 0.28 && mLeft < mRight;
  const nearBottom: boolean = mBottom <= H * 0.28 && mBottom <= mTop;
  const nearTop: boolean = mTop <= H * 0.28 && mTop < mBottom;
  if (nearRight && nearBottom) return "bottom-right";
  if (nearLeft && nearBottom) return "bottom-left";
  if (nearRight && nearTop) return "top-right";
  if (nearLeft && nearTop) return "top-left";
  return "relative";
}

function resampleGrid(src: Float32Array, sw: number, sh: number, dw: number, dh: number): Float32Array {
  const out: Float32Array<ArrayBuffer> = new Float32Array(dw * dh);
  for (let y: number = 0; y < dh; y++) {
    const sy0: number = Math.floor((y * sh) / dh);
    const sy1: number = Math.max(sy0 + 1, Math.floor(((y + 1) * sh) / dh));
    for (let x: number = 0; x < dw; x++) {
      const sx0: number = Math.floor((x * sw) / dw);
      const sx1: number = Math.max(sx0 + 1, Math.floor(((x + 1) * sw) / dw));
      let sum: number = 0;
      let cnt: number = 0;
      for (let yy: number = sy0; yy < sy1 && yy < sh; yy++) {
        for (let xx: number = sx0; xx < sx1 && xx < sw; xx++) {
          sum += src[yy * sw + xx]!;
          cnt++;
        }
      }
      out[y * dw + x] = cnt ? sum / cnt : 0;
    }
  }
  return out;
}

const KNOWN_WATERMARK_NAMES: Array<{ re: RegExp; label: string }> = [
  { re: /\bveo\b/i, label: "Veo" },
  { re: /\bsora\b/i, label: "Sora" },
  { re: /\brunway\b/i, label: "Runway" },
  { re: /\bkling\b/i, label: "Kling" },
  { re: /\bpika\b/i, label: "Pika" },
  { re: /\bluma\b/i, label: "Luma" },
  { re: /\bhailuo\b/i, label: "Hailuo" },
  { re: /\bmidjourney\b/i, label: "Midjourney" },
  { re: /\btiktok\b/i, label: "TikTok" },
  { re: /\bcapcut\b/i, label: "CapCut" },
  { re: /\bshutterstock\b/i, label: "Shutterstock" },
  { re: /\bgetty\b/i, label: "Getty" },
  { re: /\bistock\b/i, label: "iStock" },
  { re: /\badobe\s*stock\b/i, label: "Adobe Stock" },
  { re: /\bcanva\b/i, label: "Canva" },
  { re: /\bmeta\s*ai\b/i, label: "Meta AI" },
  { re: /\bgrok\b/i, label: "Grok" },
  { re: /\bdreamina\b/i, label: "Dreamina" },
  { re: /\bheygen\b/i, label: "HeyGen" },
  { re: /\bwan\s*ai\b/i, label: "Wan AI" },
  { re: /\bseedance\b/i, label: "Seedance" },
];

export function inferWatermarkName(hintText: string, anchor: AnchorKind): { name: string; slug: string } {
  const cleaned: string = hintText.trim();
  for (const known of KNOWN_WATERMARK_NAMES) {
    if (known.re.test(cleaned)) {
      return { name: known.label, slug: known.label.toLowerCase().replace(/[^a-z0-9]+/g, "-") };
    }
  }
  const quoted: RegExpExecArray | null =
    /(?:watermark|logo|text|wordmark)\s*(?:reads?|labeled|saying|:)?\s*["'`]([A-Za-z0-9][A-Za-z0-9 _.-]{1,22})["'`]/i.exec(
      cleaned,
    );
  if (quoted?.[1]) {
    const label: string = quoted[1].trim();
    if (label.length >= 2 && !/^(the|this|that|image|video|watermark|logo)$/i.test(label)) {
      return { name: label, slug: label.toLowerCase().replace(/[^a-z0-9]+/g, "-") };
    }
  }
  const cornerLabel: string = anchor === "relative" ? "Custom" : anchor.replace("-", " ");
  const nice: string = cornerLabel.charAt(0).toUpperCase() + cornerLabel.slice(1);
  return { name: `Auto (${nice})`, slug: `auto-${anchor}` };
}

/**
 * Calibrates a reusable watermark profile by comparing the original watermarked media
 * against the verified clean output produced by General AI removal.
 */
export function calibrateWatermarkProfile(options: {
  sourcePath: string;
  cleanPath: string;
  kind: WatermarkMediaKind;
  nameHint?: string;
  nameOverride?: string;
  version?: number;
}): CalibratedWatermarkProfile | null {
  const ffmpeg: string | null = whichBin("ffmpeg");
  if (!ffmpeg) return null;
  const srcMeta: MediaProbe | null = probeSimple(options.sourcePath);
  const clnMeta: MediaProbe | null = probeSimple(options.cleanPath);
  if (!srcMeta || !clnMeta) return null;
  if (srcMeta.width !== clnMeta.width || srcMeta.height !== clnMeta.height) return null;
  const W: number = srcMeta.width;
  const H: number = srcMeta.height;
  if (W < 64 || H < 64) return null;

  const times: (number | null)[] = sampleTimestamps(options.kind, srcMeta.durationSec, 5);

  // Stage 1: Coarse full-frame diff scan
  const maxScan: 420 = 420;
  const scale: number = Math.min(1, maxScan / Math.max(W, H));
  const scanW: number = Math.max(32, Math.round(W * scale));
  const scanH: number = Math.max(32, Math.round(H * scale));
  const scanBytes: number = scanW * scanH * 3;
  const scanVf: string = scanW === W && scanH === H ? "" : `scale=${scanW}:${scanH}:flags=area`;

  const coarseDiffFrames: Float32Array[] = [];
  for (const t of times) {
    const sBuf: Uint8Array<ArrayBufferLike> | null = extractRgbFrame(ffmpeg, options.sourcePath, t, scanVf, scanBytes);
    const cBuf: Uint8Array<ArrayBufferLike> | null = extractRgbFrame(ffmpeg, options.cleanPath, t, scanVf, scanBytes);
    if (!sBuf || !cBuf) continue;
    const d: Float32Array<ArrayBuffer> = new Float32Array(scanW * scanH);
    for (let i: number = 0, p: number = 0; i < d.length; i++, p += 3) {
      const dr: number = Math.abs(sBuf[p]! - cBuf[p]!);
      const dg: number = Math.abs(sBuf[p + 1]! - cBuf[p + 1]!);
      const db: number = Math.abs(sBuf[p + 2]! - cBuf[p + 2]!);
      d[i] = Math.max(dr, dg, db);
    }
    coarseDiffFrames.push(d);
  }
  if (!coarseDiffFrames.length) return null;

  const coarseMed: Float32Array<ArrayBuffer> = new Float32Array(scanW * scanH);
  const tmpVals: number[] = new Array(coarseDiffFrames.length);
  for (let i: number = 0; i < coarseMed.length; i++) {
    for (let f: number = 0; f < coarseDiffFrames.length; f++) tmpVals[f] = coarseDiffFrames[f]![i]!;
    coarseMed[i] = medianOf(tmpVals.slice());
  }

  const coarseBox: { x: number; y: number; w: number; h: number } | null = detectCoarseBoundingBox(
    coarseMed,
    scanW,
    scanH,
  );
  if (!coarseBox) return null;

  // Map coarse box back to native resolution with safety margin for exact calibration.
  const pad: number = Math.max(12, Math.round(Math.min(W, H) * 0.02));
  const roiX: number = Math.max(0, Math.floor((coarseBox.x * W) / scanW) - pad);
  const roiY: number = Math.max(0, Math.floor((coarseBox.y * H) / scanH) - pad);
  const roiX2: number = Math.min(W, Math.ceil(((coarseBox.x + coarseBox.w) * W) / scanW) + pad);
  const roiY2: number = Math.min(H, Math.ceil(((coarseBox.y + coarseBox.h) * H) / scanH) + pad);
  const roiW: number = roiX2 - roiX;
  const roiH: number = roiY2 - roiY;
  if (roiW < 12 || roiH < 10) return null;

  // Stage 2: Native-resolution ROI diff & alpha calibration
  const roiBytes: number = roiW * roiH * 3;
  const cropVf: string = `crop=${roiW}:${roiH}:${roiX}:${roiY}:exact=1`;
  const srcRois: Uint8Array[] = [];
  const clnRois: Uint8Array[] = [];
  for (const t of times) {
    const sBuf: Uint8Array<ArrayBufferLike> | null = extractRgbFrame(ffmpeg, options.sourcePath, t, cropVf, roiBytes);
    const cBuf: Uint8Array<ArrayBufferLike> | null = extractRgbFrame(ffmpeg, options.cleanPath, t, cropVf, roiBytes);
    if (sBuf && cBuf) {
      srcRois.push(sBuf);
      clnRois.push(cBuf);
    }
  }
  if (!srcRois.length) return null;

  const roiN: number = roiW * roiH;
  const medAbs: Float32Array<ArrayBuffer> = new Float32Array(roiN);
  const medSigned: Float32Array<ArrayBuffer> = new Float32Array(roiN);
  const borderSamples: number[] = [];

  for (let i: number = 0; i < roiN; i++) {
    const absArr: number[] = [];
    const sigArr: number[] = [];
    const p: number = i * 3;
    for (let f: number = 0; f < srcRois.length; f++) {
      const sr: number = srcRois[f]![p]!;
      const sg: number = srcRois[f]![p + 1]!;
      const sb: number = srcRois[f]![p + 2]!;
      const cr: number = clnRois[f]![p]!;
      const cg: number = clnRois[f]![p + 1]!;
      const cb: number = clnRois[f]![p + 2]!;
      absArr.push(Math.max(Math.abs(sr - cr), Math.abs(sg - cg), Math.abs(sb - cb)));
      sigArr.push(lumaOf(sr, sg, sb) - lumaOf(cr, cg, cb));
    }
    const ma: number = medianOf(absArr);
    const ms: number = medianOf(sigArr);
    medAbs[i] = ma;
    medSigned[i] = ms;
    const x: number = i % roiW;
    const y: number = (i / roiW) | 0;
    if (x < 3 || x >= roiW - 3 || y < 3 || y >= roiH - 3) borderSamples.push(ma);
  }

  const borderNoise: number = percentileOf(borderSamples, 0.9);
  const tightThr: number = Math.max(8, borderNoise * 2.5 + 4);

  let tx0: number = roiW;
  let ty0: number = roiH;
  let tx1: number = -1;
  let ty1: number = -1;
  let activeCount: number = 0;
  let posEnergy: number = 0;
  let negEnergy: number = 0;

  for (let y: number = 0; y < roiH; y++) {
    for (let x: number = 0; x < roiW; x++) {
      const idx: number = y * roiW + x;
      if (medAbs[idx]! < tightThr) continue;
      if (x < tx0) tx0 = x;
      if (x > tx1) tx1 = x;
      if (y < ty0) ty0 = y;
      if (y > ty1) ty1 = y;
      activeCount++;
      if (medSigned[idx]! > 0) posEnergy += medSigned[idx]!;
      else negEnergy += -medSigned[idx]!;
    }
  }

  if (tx1 <= tx0 || ty1 <= ty0 || activeCount < 16) return null;

  tx0 = Math.max(0, tx0 - 2);
  ty0 = Math.max(0, ty0 - 2);
  tx1 = Math.min(roiW - 1, tx1 + 2);
  ty1 = Math.min(roiH - 1, ty1 + 2);
  const bw: number = tx1 - tx0 + 1;
  const bh: number = ty1 - ty0 + 1;
  const bx: number = roiX + tx0;
  const by: number = roiY + ty0;
  if (bw < 10 || bh < 8 || (bw * bh) / (W * H) > 0.18) return null;

  const polarity: -1 | 0 | 1 = posEnergy > negEnergy * 2.2 ? 1 : negEnergy > posEnergy * 2.2 ? -1 : 0;
  const oppositeRatio: number = Math.min(posEnergy, negEnergy) / Math.max(1, Math.max(posEnergy, negEnergy));

  const tightSigned: Float32Array<ArrayBuffer> = new Float32Array(bw * bh);
  const tightAbs: Float32Array<ArrayBuffer> = new Float32Array(bw * bh);
  for (let y: number = 0; y < bh; y++) {
    for (let x: number = 0; x < bw; x++) {
      const srcIdx: number = (ty0 + y) * roiW + (tx0 + x);
      const dstIdx: number = y * bw + x;
      tightSigned[dstIdx] = medSigned[srcIdx]!;
      tightAbs[dstIdx] = medAbs[srcIdx]!;
    }
  }

  // Test constant-color translucent alpha unblending ONLY for genuinely translucent, low-shadow overlays.
  // Near-opaque text (e.g. Veo with rawPeakAlpha > 0.68 or a dark drop shadow) must use delogo instead of 1/(1-a) blow-up.
  let mode: RemovalEngineMode = "delogo";
  const overlayColor: [number, number, number] = polarity === -1 ? [0, 0, 0] : [255, 255, 255];
  let rawPeakAlpha: number = 0;
  let alphaMapB64: string | null = null;

  if (polarity !== 0 && oppositeRatio < 0.12) {
    const C: 0 | 255 = polarity === 1 ? 255 : 0;
    const alphaF: Float32Array<ArrayBuffer> = new Float32Array(bw * bh);
    for (let y: number = 0; y < bh; y++) {
      for (let x: number = 0; x < bw; x++) {
        const roiIdx: number = (ty0 + y) * roiW + (tx0 + x);
        if (medAbs[roiIdx]! < tightThr * 0.65) continue;
        const p: number = roiIdx * 3;
        const ests: number[] = [];
        for (let f: number = 0; f < srcRois.length; f++) {
          for (let ch: number = 0; ch < 3; ch++) {
            const cVal: number = clnRois[f]![p + ch]!;
            const sVal: number = srcRois[f]![p + ch]!;
            const denom: number = C - cVal;
            if (Math.abs(denom) < 28) continue;
            const a: number = (sVal - cVal) / denom;
            if (a > 0 && a <= 1.05) ests.push(Math.min(1, a));
          }
        }
        if (ests.length) {
          const rawA: number = Math.max(0, Math.min(1, medianOf(ests)));
          if (rawA > rawPeakAlpha) rawPeakAlpha = rawA;
          alphaF[y * bw + x] = rawA >= 0.025 ? Math.min(0.68, rawA) : 0;
        }
      }
    }

    let origErr: number = 0;
    let unblendErr: number = 0;
    let evalCount: number = 0;
    for (let y: number = 0; y < bh; y++) {
      for (let x: number = 0; x < bw; x++) {
        const a: number = alphaF[y * bw + x]!;
        if (a < 0.03) continue;
        const roiIdx: number = (ty0 + y) * roiW + (tx0 + x);
        const p: number = roiIdx * 3;
        for (let f: number = 0; f < srcRois.length; f++) {
          for (let ch: number = 0; ch < 3; ch++) {
            const sVal: number = srcRois[f]![p + ch]!;
            const cVal: number = clnRois[f]![p + ch]!;
            const inv: number = Math.max(0, Math.min(255, (sVal - a * C) / Math.max(0.25, 1 - a)));
            origErr += Math.abs(sVal - cVal);
            unblendErr += Math.abs(inv - cVal);
            evalCount++;
          }
        }
      }
    }

    if (evalCount >= 30 && rawPeakAlpha >= 0.06 && rawPeakAlpha <= 0.68 && unblendErr < origErr * 0.45) {
      mode = "unblend";
      const alphaBytes: Uint8Array<ArrayBuffer> = new Uint8Array(bw * bh);
      for (let i: number = 0; i < alphaBytes.length; i++) {
        alphaBytes[i] = Math.max(0, Math.min(255, Math.round(alphaF[i]! * 255)));
      }
      alphaMapB64 = deflateSync(alphaBytes).toString("base64");
    }
  }

  // Build compact detection template (max 48px on longest side).
  const maxSig: 48 = 48;
  const sigScale: number = Math.min(1, maxSig / Math.max(bw, bh));
  const sigW: number = Math.max(8, Math.round(bw * sigScale));
  const sigH: number = Math.max(6, Math.round(bh * sigScale));
  const sigSigned: Float32Array<ArrayBufferLike> = resampleGrid(tightSigned, bw, bh, sigW, sigH);
  const sigAbs: Float32Array<ArrayBufferLike> = resampleGrid(tightAbs, bw, bh, sigW, sigH);

  let maxSigVal: number = 0;
  for (let i: number = 0; i < sigSigned.length; i++) {
    const v: number = Math.abs(sigSigned[i]!);
    if (v > maxSigVal) maxSigVal = v;
  }
  if (maxSigVal < 4) return null;

  const signedQ: Int8Array<ArrayBuffer> = new Int8Array(sigW * sigH);
  const activeMask: Uint8Array<ArrayBuffer> = new Uint8Array(sigW * sigH);
  let contrastSum: number = 0;
  let contrastCount: number = 0;
  const maskThr: number = Math.max(5, maxSigVal * 0.25);

  for (let i: number = 0; i < sigSigned.length; i++) {
    signedQ[i] = Math.max(-127, Math.min(127, Math.round((sigSigned[i]! / maxSigVal) * 127)));
    if (sigAbs[i]! >= maskThr) {
      activeMask[i] = 1;
      contrastSum += polarity !== 0 ? sigSigned[i]! * polarity : sigAbs[i]!;
      contrastCount++;
    }
  }
  if (contrastCount < 4) return null;
  const expectedContrast: number = contrastSum / contrastCount;
  const minContrast: number = Math.max(4.5, expectedContrast * 0.28);

  const anchor: AnchorKind = chooseAnchor({ x: bx, y: by, w: bw, h: bh }, W, H);
  const shortSide: number = Math.min(W, H);
  const marginX: number = anchor === "bottom-right" || anchor === "top-right" ? W - (bx + bw) : bx;
  const marginY: number = anchor === "bottom-right" || anchor === "bottom-left" ? H - (by + bh) : by;
  const inferred: { name: string; slug: string } = inferWatermarkName(options.nameHint ?? "", anchor);
  const finalName: string = options.nameOverride?.trim() || inferred.name;

  return {
    version: options.version ?? 1,
    name: finalName,
    generatedAt: new Date().toISOString(),
    refWidth: W,
    refHeight: H,
    anchor,
    box: { x: bx, y: by, w: bw, h: bh },
    removalPadPx: mode === "delogo" ? 2 : 0,
    anchorMetrics: {
      shortSide,
      marginXFrac: marginX / shortSide,
      marginYFrac: marginY / shortSide,
      wFrac: bw / shortSide,
      hFrac: bh / shortSide,
      rx: bx / W,
      ry: by / H,
      rw: bw / W,
      rh: bh / H,
    },
    mode,
    overlayColor,
    peakAlpha: Number(rawPeakAlpha.toFixed(4)),
    alphaMapW: bw,
    alphaMapH: bh,
    alphaMapB64,
    polarity,
    sigW,
    sigH,
    signedTemplateB64: deflateSync(Buffer.from(signedQ.buffer)).toString("base64"),
    activeMaskB64: deflateSync(activeMask).toString("base64"),
    expectedContrast: Number(expectedContrast.toFixed(2)),
    minContrast: Number(minContrast.toFixed(2)),
  };
}

function renderEngineBlock(profile: CalibratedWatermarkProfile): { extraImports: string; code: string } {
  if (profile.mode === "unblend" && profile.alphaMapB64) {
    return {
      extraImports: `import { deflateSync, inflateSync } from "node:zlib";`,
      code: `function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const t = Buffer.from(type, "ascii");
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([t, data])), 0);
  return Buffer.concat([len, t, data, crc]);
}

function writeGrayPng(filePath, width, height, pixels) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 0;
  const raw = Buffer.alloc((width + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (width + 1)] = 0;
    for (let x = 0; x < width; x++) raw[y * (width + 1) + 1 + x] = pixels[y * width + x];
  }
  const png = Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk("IHDR", ihdr),
    pngChunk("IDAT", deflateSync(raw)),
    pngChunk("IEND", Buffer.alloc(0)),
  ]);
  writeFileSync(filePath, png);
}

/** Inverse-alpha unblending engine calibrated for translucent watermark overlays. */
async function renderCleanMedia(inputPath, outputPath, meta, box, tempDir) {
  const ext = extname(outputPath).toLowerCase() || (meta.isImage ? ".png" : ".mp4");
  const isImageOut = meta.isImage || IMAGE_EXTENSIONS.has(ext);
  const tmpOut = joinPath(dirname(outputPath), \`.\${basename(outputPath)}.partial\${ext}\`);

  const alphaRaw = inflateSync(Buffer.from(PROFILE.alphaMapB64, "base64"));
  const maskPath = joinPath(tempDir, "alpha-mask.png");
  writeGrayPng(maskPath, PROFILE.alphaMapW, PROFILE.alphaMapH, alphaRaw);

  const args = ["-nostdin", "-v", "error", "-y", "-i", inputPath];
  if (!isImageOut) args.push("-loop", "1");
  args.push("-i", maskPath);

  const [cr, cg, cb] = PROFILE.overlayColor;
  const exprG = \`clip((A-(B/255)*\${cg})/max(0.25,1-B/255),0,255)\`;
  const exprB = \`clip((A-(B/255)*\${cb})/max(0.25,1-B/255),0,255)\`;
  const exprR = \`clip((A-(B/255)*\${cr})/max(0.25,1-B/255),0,255)\`;
  const maskScale = (box.w === PROFILE.alphaMapW && box.h === PROFILE.alphaMapH)
    ? "[1:v]format=gbrp[m]"
    : \`[1:v]scale=\${box.w}:\${box.h}:flags=lanczos,format=gbrp[m]\`;
  const blendSuffix = isImageOut ? "" : ":shortest=1";
  const outFmt = isImageOut ? "" : ",format=yuv420p";
  const filterComplex =
    \`[0:v]split=2[base][src];\` +
    \`[src]crop=\${box.w}:\${box.h}:\${box.x}:\${box.y}:exact=1,format=gbrp[roi];\` +
    \`\${maskScale};\` +
    \`[roi][m]blend=c0_expr='\${exprG}':c1_expr='\${exprB}':c2_expr='\${exprR}'\${blendSuffix}[fixed];\` +
    \`[base][fixed]overlay=\${box.x}:\${box.y}:shortest=1\${outFmt}[vout]\`;
  args.push("-filter_complex", filterComplex, "-map", "[vout]");

  await encodeOutput(args, isImageOut, ext, tmpOut, outputPath);
}`,
    };
  }

  if (profile.mode === "ai-repair" && profile.repairScript?.code) {
    return {
      extraImports: `import { copyFileSync, linkSync, unlinkSync } from "node:fs";\nimport { inflateSync } from "node:zlib";`,
      code: `const EMBEDDED_REPAIR_MJS = ${JSON.stringify(profile.repairScript.code)};
const EMBEDDED_SOURCE_EXT = ${JSON.stringify(profile.repairScript.sourceExt)};
const EMBEDDED_CANDIDATE_NAME = ${JSON.stringify(profile.repairScript.candidateName)};

function moveFileSafe(src, dst) {
  try {
    renameSync(src, dst);
  } catch {
    const tmp = joinPath(dirname(dst), \`.\${basename(dst)}.partial\${extname(dst)}\`);
    copyFileSync(src, tmp);
    renameSync(tmp, dst);
    try { unlinkSync(src); } catch {}
  }
}

/** AI-authored Node.js repair engine (with scaled FFmpeg delogo fallback for other resolutions or formats). */
async function renderCleanMedia(inputPath, outputPath, meta, box, tempDir) {
  const ext = extname(outputPath).toLowerCase() || (meta.isImage ? ".png" : ".mp4");
  const inExt = extname(inputPath).toLowerCase() || (meta.isImage ? ".png" : ".mp4");
  const isImageOut = meta.isImage || IMAGE_EXTENSIONS.has(ext);
  const sameResolution = meta.width === PROFILE.refWidth && meta.height === PROFILE.refHeight;
  const sameFormat = inExt === EMBEDDED_SOURCE_EXT;

  if (sameResolution && sameFormat) {
    const stagedSource = joinPath(tempDir, "source" + EMBEDDED_SOURCE_EXT);
    const repairPath = joinPath(tempDir, "repair.mjs");
    try { linkSync(inputPath, stagedSource); } catch { copyFileSync(inputPath, stagedSource); }
    writeFileSync(repairPath, EMBEDDED_REPAIR_MJS, "utf8");
    const nodeRes = await runCommand(process.execPath, [repairPath], { timeoutMs: 600_000, cwd: tempDir });
    const produced = joinPath(tempDir, EMBEDDED_CANDIDATE_NAME);
    if (nodeRes.code === 0 && existsSync(produced) && statSync(produced).size > 0) {
      moveFileSafe(produced, outputPath);
      return;
    }
  }

  // Fallback for different resolutions/formats or if Node repair did not emit candidate.
  const pad = Math.max(2, PROFILE.removalPadPx ?? 2);
  const dx = Math.max(1, Math.min(meta.width - 3, box.x - pad));
  const dy = Math.max(1, Math.min(meta.height - 3, box.y - pad));
  const dw = Math.max(2, Math.min(meta.width - dx - 1, box.w + pad * 2));
  const dh = Math.max(2, Math.min(meta.height - dy - 1, box.h + pad * 2));
  const vf = isImageOut ? \`delogo=x=\${dx}:y=\${dy}:w=\${dw}:h=\${dh}\` : \`delogo=x=\${dx}:y=\${dy}:w=\${dw}:h=\${dh},format=yuv420p\`;
  const tmpOut = joinPath(dirname(outputPath), \`.\${basename(outputPath)}.partial\${ext}\`);
  await encodeOutput(["-nostdin", "-v", "error", "-y", "-i", inputPath, "-vf", vf, "-map", "0:v:0"], isImageOut, ext, tmpOut, outputPath);
}`,
    };
  }

  // Tailored delogo engine (cleanest for opaque text/drop-shadow watermarks like Veo)
  return {
    extraImports: `import { inflateSync } from "node:zlib";`,
    code: `/** Calibrated FFmpeg delogo engine with edge-margin padding to clear opaque strokes and drop shadows. */
async function renderCleanMedia(inputPath, outputPath, meta, box) {
  const ext = extname(outputPath).toLowerCase() || (meta.isImage ? ".png" : ".mp4");
  const isImageOut = meta.isImage || IMAGE_EXTENSIONS.has(ext);
  const tmpOut = joinPath(dirname(outputPath), \`.\${basename(outputPath)}.partial\${ext}\`);
  const scaleRatio = Math.min(meta.width, meta.height) / PROFILE.anchorMetrics.shortSide;
  const pad = Math.max(1, Math.round((PROFILE.removalPadPx ?? 2) * scaleRatio));
  const dx = Math.max(1, Math.min(meta.width - 3, box.x - pad));
  const dy = Math.max(1, Math.min(meta.height - 3, box.y - pad));
  const dw = Math.max(2, Math.min(meta.width - dx - 1, box.w + pad * 2));
  const dh = Math.max(2, Math.min(meta.height - dy - 1, box.h + pad * 2));
  const vf = isImageOut
    ? \`delogo=x=\${dx}:y=\${dy}:w=\${dw}:h=\${dh}\`
    : \`delogo=x=\${dx}:y=\${dy}:w=\${dw}:h=\${dh},format=yuv420p\`;
  await encodeOutput(["-nostdin", "-v", "error", "-y", "-i", inputPath, "-vf", vf, "-map", "0:v:0"], isImageOut, ext, tmpOut, outputPath);
}`,
  };
}

/** Generates a complete, tailored standalone Node.js + FFmpeg static watermark removal script (.mjs). */
export function generateStaticWatermarkScriptSource(profile: CalibratedWatermarkProfile): string {
  const exportedProfile: {
    polarity: 0 | 1 | -1;
    sigW: number;
    sigH: number;
    signedTemplateB64: string;
    activeMaskB64: string;
    expectedContrast: number;
    minContrast: number;
    overlayColor?: [number, number, number];
    peakAlpha?: number;
    alphaMapW?: number;
    alphaMapH?: number;
    alphaMapB64?: string | null;
    version: number;
    name: string;
    generatedAt: string;
    refWidth: number;
    refHeight: number;
    anchor: AnchorKind;
    box: { x: number; y: number; w: number; h: number };
    removalPadPx: number;
    anchorMetrics: {
      shortSide: number;
      marginXFrac: number;
      marginYFrac: number;
      wFrac: number;
      hFrac: number;
      rx: number;
      ry: number;
      rw: number;
      rh: number;
    };
    mode: RemovalEngineMode;
  } = {
    version: profile.version,
    name: profile.name,
    generatedAt: profile.generatedAt,
    refWidth: profile.refWidth,
    refHeight: profile.refHeight,
    anchor: profile.anchor,
    box: profile.box,
    removalPadPx: profile.removalPadPx,
    anchorMetrics: profile.anchorMetrics,
    mode: profile.mode,
    ...(profile.mode === "unblend"
      ? {
          overlayColor: profile.overlayColor,
          peakAlpha: profile.peakAlpha,
          alphaMapW: profile.alphaMapW,
          alphaMapH: profile.alphaMapH,
          alphaMapB64: profile.alphaMapB64,
        }
      : {}),
    polarity: profile.polarity,
    sigW: profile.sigW,
    sigH: profile.sigH,
    signedTemplateB64: profile.signedTemplateB64,
    activeMaskB64: profile.activeMaskB64,
    expectedContrast: profile.expectedContrast,
    minContrast: profile.minContrast,
  };
  const profileJson: string = JSON.stringify(exportedProfile, null, 2);
  const engine: { extraImports: string; code: string } = renderEngineBlock(profile);

  return `#!/usr/bin/env node
/**
 * Static watermark removal script: ${profile.name} (v${profile.version})
 * Engine: ${profile.mode} | Reference: ${profile.refWidth}x${profile.refHeight} (${profile.anchor})
 * Generated: ${profile.generatedAt}
 *
 * Usage:
 *   node <script.mjs> <input> <output> [--overwrite] [--json] [--progress]
 *   node <script.mjs> <input> --check-only [--json]
 *
 * Exit codes:
 *   0  Matched (--check-only) or cleaned successfully
 *   2  Skipped / watermark not detected
 *   1  Error
 */

import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, extname, resolve } from "node:path";
${engine.extraImports}

const EXIT_OK = 0;
const EXIT_ERROR = 1;
const EXIT_SKIPPED = 2;
const WATERMARK_STEP_PREFIX = "WATERMARK_STEP ";
const IMAGE_EXTENSIONS = new Set([".png", ".jpg", ".jpeg", ".webp", ".bmp", ".tif", ".tiff"]);

const PROFILE = ${profileJson};

const activeChildren = new Set();
let activeTempDir = null;

function cleanupAndExit(code) {
  for (const child of activeChildren) {
    try { child.kill("SIGKILL"); } catch {}
  }
  activeChildren.clear();
  if (activeTempDir) {
    try { rmSync(activeTempDir, { recursive: true, force: true }); } catch {}
    activeTempDir = null;
  }
  process.exit(code);
}

for (const sig of ["SIGINT", "SIGTERM"]) {
  process.on(sig, () => cleanupAndExit(EXIT_ERROR));
}

function parseArgs(argv) {
  const opts = {
    input: null,
    output: null,
    checkOnly: false,
    overwrite: false,
    json: false,
    progress: false,
    help: false,
  };
  const positional = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--check-only") opts.checkOnly = true;
    else if (a === "--overwrite" || a === "-y") opts.overwrite = true;
    else if (a === "--json") opts.json = true;
    else if (a === "--progress") opts.progress = true;
    else if (a === "--help" || a === "-h") opts.help = true;
    else if (a.startsWith("-")) throw new Error("Unknown option: " + a);
    else positional.push(a);
  }
  opts.input = positional[0] ?? null;
  opts.output = positional[1] ?? null;
  return opts;
}

function emitStep(opts, id, message) {
  if (!opts.progress) return;
  process.stderr.write(WATERMARK_STEP_PREFIX + JSON.stringify({ id, message }) + "\\n");
}

function emitResult(opts, payload, code) {
  if (opts.json) {
    process.stdout.write(JSON.stringify(payload, null, 2) + "\\n");
  } else if (payload.message) {
    const stream = code === EXIT_ERROR ? process.stderr : process.stdout;
    stream.write(payload.message + "\\n");
  }
  return code;
}

function runCommand(bin, args, { captureBinary = false, timeoutMs = 120_000, cwd = undefined } = {}) {
  const resolvedBin =
    bin === "ffmpeg" ? (process.env.FFMPEG_PATH || "ffmpeg") : bin === "ffprobe" ? (process.env.FFPROBE_PATH || "ffprobe") : bin;
  return new Promise((resolvePromise, rejectPromise) => {
    const child = spawn(resolvedBin, args, { stdio: ["ignore", "pipe", "pipe"], windowsHide: true, ...(cwd ? { cwd } : {}) });
    activeChildren.add(child);
    const outChunks = [];
    const errChunks = [];
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      try { child.kill("SIGKILL"); } catch {}
    }, timeoutMs);
    child.stdout.on("data", (c) => outChunks.push(c));
    child.stderr.on("data", (c) => errChunks.push(c));
    child.on("error", (err) => {
      clearTimeout(timer);
      activeChildren.delete(child);
      rejectPromise(err);
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      activeChildren.delete(child);
      const stdout = captureBinary ? Buffer.concat(outChunks) : Buffer.concat(outChunks).toString("utf8");
      const stderr = Buffer.concat(errChunks).toString("utf8");
      resolvePromise({ code: timedOut ? -1 : code, stdout, stderr, timedOut });
    });
  });
}

async function probeMedia(filePath) {
  const res = await runCommand("ffprobe", [
    "-v", "error",
    "-select_streams", "v:0",
    "-show_entries", "stream=width,height,codec_name,pix_fmt,duration,nb_frames,r_frame_rate:format=duration",
    "-of", "json",
    filePath,
  ], { timeoutMs: 20_000 });
  if (res.code !== 0) throw new Error("ffprobe failed: " + res.stderr.trim());
  const data = JSON.parse(res.stdout);
  const s = data.streams?.[0];
  if (!s?.width || !s?.height) throw new Error("No valid video/image stream found.");
  const ext = extname(filePath).toLowerCase();
  const nbFrames = Number.parseInt(String(s.nb_frames ?? ""), 10);
  const rawDur = s.duration ?? data.format?.duration;
  const durationSec = rawDur && Number.isFinite(Number(rawDur)) && Number(rawDur) > 0 ? Number(rawDur) : null;
  const isImage = IMAGE_EXTENSIONS.has(ext) || (!durationSec && nbFrames === 1);
  return {
    width: Number(s.width),
    height: Number(s.height),
    durationSec,
    isImage,
    pixFmt: String(s.pix_fmt ?? ""),
  };
}

function computeTargetBox(W, H) {
  const m = PROFILE.anchorMetrics;
  if (W === PROFILE.refWidth && H === PROFILE.refHeight) {
    return { ...PROFILE.box };
  }
  const shortSide = Math.min(W, H);
  let w;
  let h;
  let x;
  let y;
  if (PROFILE.anchor === "relative") {
    w = Math.round(m.rw * W);
    h = Math.round(m.rh * H);
    x = Math.round(m.rx * W);
    y = Math.round(m.ry * H);
  } else {
    w = Math.round(m.wFrac * shortSide);
    h = Math.round(m.hFrac * shortSide);
    const mx = Math.round(m.marginXFrac * shortSide);
    const my = Math.round(m.marginYFrac * shortSide);
    x = PROFILE.anchor === "bottom-right" || PROFILE.anchor === "top-right" ? W - mx - w : mx;
    y = PROFILE.anchor === "bottom-right" || PROFILE.anchor === "bottom-left" ? H - my - h : my;
  }
  w = Math.max(8, Math.min(W - 2, w));
  h = Math.max(6, Math.min(H - 2, h));
  x = Math.max(1, Math.min(W - w - 1, x));
  y = Math.max(1, Math.min(H - h - 1, y));
  return { x, y, w, h };
}

function luma(r, g, b) {
  return 0.299 * r + 0.587 * g + 0.114 * b;
}

function medianOf(arr) {
  if (!arr.length) return 0;
  arr.sort((a, b) => a - b);
  const m = arr.length >> 1;
  return arr.length % 2 === 1 ? arr[m] : 0.5 * (arr[m - 1] + arr[m]);
}

function resample(src, sw, sh, dw, dh) {
  const out = new Float32Array(dw * dh);
  for (let y = 0; y < dh; y++) {
    const y0 = Math.floor((y * sh) / dh);
    const y1 = Math.max(y0 + 1, Math.floor(((y + 1) * sh) / dh));
    for (let x = 0; x < dw; x++) {
      const x0 = Math.floor((x * sw) / dw);
      const x1 = Math.max(x0 + 1, Math.floor(((x + 1) * sw) / dw));
      let sum = 0;
      let cnt = 0;
      for (let yy = y0; yy < y1 && yy < sh; yy++) {
        for (let xx = x0; xx < x1 && xx < sw; xx++) {
          sum += src[yy * sw + xx];
          cnt++;
        }
      }
      out[y * dw + x] = cnt ? sum / cnt : 0;
    }
  }
  return out;
}

function sampleTimes(meta) {
  if (meta.isImage || !meta.durationSec || meta.durationSec < 0.35) return [null];
  const count = Math.min(5, Math.max(2, Math.floor(meta.durationSec * 1.5)));
  const out = [];
  for (let i = 0; i < count; i++) {
    const frac = count === 1 ? 0.5 : 0.1 + (0.8 * i) / (count - 1);
    out.push(Math.max(0, Math.min(meta.durationSec - 0.05, meta.durationSec * frac)));
  }
  return out;
}

async function detectWatermark(filePath, meta) {
  const baseBox = computeTargetBox(meta.width, meta.height);
  const searchPad = Math.max(4, Math.min(10, Math.round(Math.min(baseBox.w, baseBox.h) * 0.12)));
  const borderPad = 4;
  const totalPad = searchPad + borderPad;
  const rx = Math.max(0, baseBox.x - totalPad);
  const ry = Math.max(0, baseBox.y - totalPad);
  const rx2 = Math.min(meta.width, baseBox.x + baseBox.w + totalPad);
  const ry2 = Math.min(meta.height, baseBox.y + baseBox.h + totalPad);
  const rw = rx2 - rx;
  const rh = ry2 - ry;
  const expectedBytes = rw * rh * 3;
  const times = sampleTimes(meta);
  const frames = [];

  for (const t of times) {
    const args = ["-nostdin", "-v", "error"];
    if (t !== null && t > 0) args.push("-ss", t.toFixed(3));
    args.push("-i", filePath, "-frames:v", "1", "-vf", \`crop=\${rw}:\${rh}:\${rx}:\${ry}:exact=1\`, "-f", "rawvideo", "-pix_fmt", "rgb24", "pipe:1");
    const res = await runCommand("ffmpeg", args, { captureBinary: true, timeoutMs: 25_000 });
    if (res.code === 0 && res.stdout.length >= expectedBytes) {
      const l = new Float32Array(rw * rh);
      for (let i = 0, p = 0; i < l.length; i++, p += 3) {
        l[i] = luma(res.stdout[p], res.stdout[p + 1], res.stdout[p + 2]);
      }
      frames.push(l);
    }
  }
  if (!frames.length) return { detected: false, reason: "could-not-decode-frames", box: baseBox };

  const medLuma = new Float32Array(rw * rh);
  for (let i = 0; i < medLuma.length; i++) {
    const vals = [];
    for (let f = 0; f < frames.length; f++) vals.push(frames[f][i]);
    medLuma[i] = medianOf(vals);
  }

  const tmplRaw = inflateSync(Buffer.from(PROFILE.signedTemplateB64, "base64"));
  const tmpl = new Int8Array(tmplRaw.buffer, tmplRaw.byteOffset, PROFILE.sigW * PROFILE.sigH);
  const activeMask = inflateSync(Buffer.from(PROFILE.activeMaskB64, "base64"));

  let tmplMean = 0;
  for (let i = 0; i < tmpl.length; i++) tmplMean += tmpl[i];
  tmplMean /= tmpl.length;
  let tmplNorm = 0;
  for (let i = 0; i < tmpl.length; i++) {
    const d = tmpl[i] - tmplMean;
    tmplNorm += d * d;
  }
  tmplNorm = Math.sqrt(tmplNorm);
  if (tmplNorm < 1e-6) return { detected: false, reason: "invalid-template", box: baseBox };

  const localBaseX = baseBox.x - rx;
  const localBaseY = baseBox.y - ry;
  const maxShift = Math.min(4, searchPad);

  let bestScore = -1;
  let bestNcc = -1;
  let bestContrast = 0;
  let bestBox = baseBox;

  for (let dy = -maxShift; dy <= maxShift; dy += 2) {
    for (let dx = -maxShift; dx <= maxShift; dx += 2) {
      const cx = localBaseX + dx;
      const cy = localBaseY + dy;
      if (cx < 2 || cy < 2 || cx + baseBox.w + 2 > rw || cy + baseBox.h + 2 > rh) continue;

      const leftEdge = new Float32Array(baseBox.h);
      const rightEdge = new Float32Array(baseBox.h);
      const topEdge = new Float32Array(baseBox.w);
      const botEdge = new Float32Array(baseBox.w);
      for (let y = 0; y < baseBox.h; y++) {
        leftEdge[y] = 0.5 * (medLuma[(cy + y) * rw + (cx - 1)] + medLuma[(cy + y) * rw + (cx - 2)]);
        rightEdge[y] = 0.5 * (medLuma[(cy + y) * rw + (cx + baseBox.w)] + medLuma[(cy + y) * rw + (cx + baseBox.w + 1)]);
      }
      for (let x = 0; x < baseBox.w; x++) {
        topEdge[x] = 0.5 * (medLuma[(cy - 1) * rw + (cx + x)] + medLuma[(cy - 2) * rw + (cx + x)]);
        botEdge[x] = 0.5 * (medLuma[(cy + baseBox.h) * rw + (cx + x)] + medLuma[(cy + baseBox.h + 1) * rw + (cx + x)]);
      }

      const residual = new Float32Array(baseBox.w * baseBox.h);
      for (let y = 0; y < baseBox.h; y++) {
        const ty = (y + 0.5) / baseBox.h;
        for (let x = 0; x < baseBox.w; x++) {
          const tx = (x + 0.5) / baseBox.w;
          const bgH = leftEdge[y] * (1 - tx) + rightEdge[y] * tx;
          const bgV = topEdge[x] * (1 - ty) + botEdge[x] * ty;
          const bg = 0.5 * (bgH + bgV);
          residual[y * baseBox.w + x] = medLuma[(cy + y) * rw + (cx + x)] - bg;
        }
      }

      const resGrid = resample(residual, baseBox.w, baseBox.h, PROFILE.sigW, PROFILE.sigH);
      let resMean = 0;
      for (let i = 0; i < resGrid.length; i++) resMean += resGrid[i];
      resMean /= resGrid.length;

      let dot = 0;
      let resNorm = 0;
      let actContrastSum = 0;
      let actCount = 0;
      let bgContrastSum = 0;
      let bgCount = 0;

      for (let i = 0; i < resGrid.length; i++) {
        const rv = resGrid[i] - resMean;
        const tv = tmpl[i] - tmplMean;
        dot += rv * tv;
        resNorm += rv * rv;
        if (activeMask[i]) {
          actContrastSum += PROFILE.polarity !== 0 ? resGrid[i] * PROFILE.polarity : Math.abs(resGrid[i]);
          actCount++;
        } else {
          bgContrastSum += PROFILE.polarity !== 0 ? resGrid[i] * PROFILE.polarity : Math.abs(resGrid[i]);
          bgCount++;
        }
      }
      resNorm = Math.sqrt(resNorm);
      const ncc = resNorm > 1e-6 ? dot / (resNorm * tmplNorm) : 0;
      const actMean = actCount ? actContrastSum / actCount : 0;
      const bgMean = bgCount ? bgContrastSum / bgCount : 0;
      const contrast = actMean - bgMean * 0.5;
      const score = ncc * Math.max(0, contrast);

      if (score > bestScore) {
        bestScore = score;
        bestNcc = ncc;
        bestContrast = contrast;
        bestBox = { x: rx + cx, y: ry + cy, w: baseBox.w, h: baseBox.h };
      }
    }
  }

  const detected = bestNcc >= 0.45 && bestContrast >= PROFILE.minContrast;
  return {
    detected,
    ncc: Number(bestNcc.toFixed(4)),
    contrast: Number(bestContrast.toFixed(2)),
    minContrast: PROFILE.minContrast,
    box: bestBox,
  };
}

async function encodeOutput(baseArgs, isImageOut, ext, tmpOut, outputPath) {
  if (isImageOut) {
    const imgArgs = [...baseArgs, "-frames:v", "1", "-update", "1"];
    if (ext === ".jpg" || ext === ".jpeg") imgArgs.push("-q:v", "2");
    else if (ext === ".webp") imgArgs.push("-quality", "92");
    imgArgs.push(tmpOut);
    const res = await runCommand("ffmpeg", imgArgs, { timeoutMs: 120_000 });
    if (res.code !== 0) throw new Error("FFmpeg image render failed: " + res.stderr.trim());
  } else {
    const videoArgs = [
      ...baseArgs,
      "-map", "0:a?",
      "-c:v", "libx264", "-crf", "16", "-preset", "medium",
      "-fps_mode", "passthrough",
      "-movflags", "+faststart",
      "-c:a", "copy",
      tmpOut,
    ];
    let res = await runCommand("ffmpeg", videoArgs, { timeoutMs: 600_000 });
    if (res.code !== 0) {
      const fallbackArgs = videoArgs.slice(0, -3).concat(["-c:a", "aac", "-b:a", "192k", tmpOut]);
      res = await runCommand("ffmpeg", fallbackArgs, { timeoutMs: 600_000 });
      if (res.code !== 0) throw new Error("FFmpeg video render failed: " + res.stderr.trim());
    }
  }
  if (!existsSync(tmpOut) || statSync(tmpOut).size === 0) {
    throw new Error("Rendered output file is empty.");
  }
  renameSync(tmpOut, outputPath);
}

${engine.code}

function joinPath(a, b) {
  return resolve(a, b);
}

async function main() {
  let opts;
  try {
    opts = parseArgs(process.argv.slice(2));
  } catch (err) {
    return emitResult({ json: process.argv.includes("--json") }, { status: "error", message: err.message }, EXIT_ERROR);
  }
  if (opts.help || !opts.input || (!opts.checkOnly && !opts.output)) {
    return emitResult(opts, { status: "error", message: "Usage: <script> <input> <output> [--overwrite] [--json] [--progress] | --check-only" }, EXIT_ERROR);
  }

  const inputPath = resolve(opts.input);
  if (!existsSync(inputPath)) {
    return emitResult(opts, { status: "error", message: "Input file does not exist: " + inputPath }, EXIT_ERROR);
  }

  const outputPath = opts.output ? resolve(opts.output) : null;
  if (outputPath && !opts.overwrite && existsSync(outputPath)) {
    return emitResult(opts, { status: "error", message: "Output file already exists (pass --overwrite)." }, EXIT_ERROR);
  }

  emitStep(opts, "inspect", \`Inspecting \${basename(inputPath)}\`);
  let meta;
  try {
    meta = await probeMedia(inputPath);
  } catch (err) {
    return emitResult(opts, { status: "error", message: err.message }, EXIT_ERROR);
  }

  emitStep(opts, "detect", \`Checking for \${PROFILE.name} watermark (\${meta.width}x\${meta.height})\`);
  const det = await detectWatermark(inputPath, meta);
  if (!det.detected) {
    return emitResult(opts, {
      status: "skipped",
      reason: "watermark-not-detected",
      message: \`Skipped: \${PROFILE.name} watermark was not detected in \${basename(inputPath)} (ncc=\${det.ncc}, contrast=\${det.contrast}).\`,
      details: det,
    }, EXIT_SKIPPED);
  }

  if (opts.checkOnly) {
    return emitResult(opts, {
      status: "matched",
      message: \`Matched \${PROFILE.name} watermark (\${PROFILE.mode}, v\${PROFILE.version}) in \${basename(inputPath)} (ncc=\${det.ncc}).\`,
      details: {
        profile: PROFILE.name,
        version: PROFILE.version,
        mode: PROFILE.mode,
        dimensions: \`\${meta.width}x\${meta.height}\`,
        detection: det,
      },
    }, EXIT_OK);
  }

  activeTempDir = mkdtempSync(joinPath(tmpdir(), "wm-static-"));
  try {
    emitStep(opts, "render", \`Removing \${PROFILE.name} watermark (\${PROFILE.mode})\`);
    await renderCleanMedia(inputPath, outputPath, meta, det.box, activeTempDir);

    emitStep(opts, "verify", "Verifying clean output");
    const outMeta = await probeMedia(outputPath);
    if (outMeta.width !== meta.width || outMeta.height !== meta.height) {
      throw new Error("Output dimensions did not match input.");
    }
    const post = await detectWatermark(outputPath, outMeta);

    emitStep(opts, "publish", \`Saved clean output to \${basename(outputPath)}\`);
    return emitResult(opts, {
      status: "cleaned",
      message: \`Cleaned \${PROFILE.name} watermark from \${basename(inputPath)} using static script (\${PROFILE.mode}, v\${PROFILE.version}).\`,
      details: {
        input: inputPath,
        output: outputPath,
        profile: PROFILE.name,
        version: PROFILE.version,
        mode: PROFILE.mode,
        before: det,
        after: post,
      },
    }, EXIT_OK);
  } catch (err) {
    return emitResult(opts, { status: "error", message: err instanceof Error ? err.message : String(err) }, EXIT_ERROR);
  } finally {
    if (activeTempDir) {
      try { rmSync(activeTempDir, { recursive: true, force: true }); } catch {}
      activeTempDir = null;
    }
  }
}

main().then((code) => process.exit(code)).catch((err) => {
  process.stderr.write((err instanceof Error ? err.message : String(err)) + "\\n");
  process.exit(EXIT_ERROR);
});
`;
}

async function runGeneratedScriptSelfTest(options: {
  scriptPath: string;
  inputFramePath: string;
  outputFramePath: string;
  workDir: string;
  signal?: AbortSignal;
}): Promise<{ ok: boolean; afterDetected: boolean; afterContrast: number; message: string }> {
  options.signal?.throwIfAborted();
  const child: import("node:child_process").ChildProcessByStdio<
    null,
    import("node:stream").Readable,
    import("node:stream").Readable
  > = spawn(
    process.execPath,
    [options.scriptPath, options.inputFramePath, options.outputFramePath, "--overwrite", "--json"],
    {
      windowsHide: true,
      stdio: ["ignore", "pipe", "pipe"],
      env: {
        ...process.env,
        TMPDIR: options.workDir,
        TMP: options.workDir,
        TEMP: options.workDir,
        ...(whichBin("ffmpeg") ? { FFMPEG_PATH: whichBin("ffmpeg")! } : {}),
        ...(whichBin("ffprobe") ? { FFPROBE_PATH: whichBin("ffprobe")! } : {}),
      },
    },
  );
  let stdout: string = "";
  let stderr: string = "";
  child.stdout.setEncoding("utf8").on("data", (c: string) => {
    stdout += c;
  });
  child.stderr.setEncoding("utf8").on("data", (c: string) => {
    stderr += c;
  });
  const code: number | null = await new Promise<number | null>((done, fail) => {
    child.once("error", fail);
    child.once("close", done);
  });
  let parsed: { status?: string; message?: string; details?: { after?: { detected?: boolean; contrast?: number } } } =
    {};
  try {
    parsed = JSON.parse(stdout) ?? {};
  } catch {}
  const afterDetected: boolean = Boolean(parsed.details?.after?.detected);
  const afterContrast: number =
    typeof parsed.details?.after?.contrast === "number" ? parsed.details.after.contrast : 999;
  const ok: boolean = code === 0 && parsed.status === "cleaned" && !afterDetected;
  return {
    ok,
    afterDetected,
    afterContrast,
    message: parsed.message || stderr.trim() || `exit ${code}`,
  };
}

/**
 * Calibrates, generates, and self-verifies (--check-only matches source, skips clean output,
 * AND running the script itself clears the watermark cleanly) a standalone static script.
 */
export async function prepareWatermarkScript(options: {
  sourcePath: string;
  cleanPath: string;
  kind: WatermarkMediaKind;
  workDir: string;
  mediaSize?: { width: number | null; height: number | null };
  nameHint?: string;
  nameOverride?: string;
  targetVersion?: number;
  repairScript?: string;
  sourceExt?: string;
  candidateName?: string;
  preferAiRepair?: boolean;
  signal?: AbortSignal;
  onPhase?: (phase: string) => void;
  onLog?: (msg: string) => void;
}): Promise<PreparedWatermarkScript> {
  if (
    options.mediaSize?.width &&
    options.mediaSize?.height &&
    (options.mediaSize.width < 64 || options.mediaSize.height < 64)
  ) {
    return { ok: false, reason: "Media dimensions are below minimum size for static script calibration." };
  }

  const baseProfile: CalibratedWatermarkProfile | null = calibrateWatermarkProfile({
    sourcePath: options.sourcePath,
    cleanPath: options.cleanPath,
    kind: options.kind,
    ...(options.nameHint !== undefined ? { nameHint: options.nameHint } : {}),
    ...(options.nameOverride !== undefined ? { nameOverride: options.nameOverride } : {}),
    version: options.targetVersion ?? 1,
  });
  if (!baseProfile) {
    const reason: "Could not isolate a localized static watermark region from before/after diff." =
      "Could not isolate a localized static watermark region from before/after diff.";
    options.onLog?.(`Static script calibration skipped: ${reason}`);
    return { ok: false, reason };
  }
  options.onPhase?.(
    options.nameOverride
      ? `Preparing updated ${baseProfile.name} static script`
      : "Exporting new static watermark script",
  );
  options.onLog?.(
    `Calibrated watermark profile (${baseProfile.name}, initial mode=${baseProfile.mode}, peakAlpha=${baseProfile.peakAlpha}).`,
  );

  const verifyDir: string = join(options.workDir, "export-verify");
  mkdirSync(verifyDir, { recursive: true });
  const tempScriptPath: string = join(verifyDir, "candidate-static-script.mjs");
  const testInFrame: string = join(verifyDir, "self-test-in.png");
  const testOutFrame: string = join(verifyDir, "self-test-out.png");

  try {
    // Prepare a 1-frame PNG sample for fast post-removal self-verification.
    const ffmpeg: string | null = whichBin("ffmpeg");
    let hasSampleFrame: boolean = false;
    if (options.kind === "image") {
      const ext: string = extname(options.sourcePath).toLowerCase() || ".png";
      const imgIn: string = join(verifyDir, `self-test-in${ext}`);
      copyFileSync(options.sourcePath, imgIn);
      if (ext === ".png") {
        hasSampleFrame = true;
      } else if (ffmpeg) {
        const r: import("node:child_process").SpawnSyncReturns<NonSharedBuffer> = spawnSync(
          ffmpeg,
          ["-nostdin", "-v", "error", "-y", "-i", options.sourcePath, "-frames:v", "1", "-update", "1", testInFrame],
          { windowsHide: true, timeout: 20_000 },
        );
        hasSampleFrame = r.status === 0 && existsSync(testInFrame);
      }
    } else if (ffmpeg) {
      const r: import("node:child_process").SpawnSyncReturns<NonSharedBuffer> = spawnSync(
        ffmpeg,
        [
          "-nostdin",
          "-v",
          "error",
          "-y",
          "-ss",
          "1.0",
          "-i",
          options.sourcePath,
          "-frames:v",
          "1",
          "-update",
          "1",
          testInFrame,
        ],
        { windowsHide: true, timeout: 20_000 },
      );
      if (r.status === 0 && existsSync(testInFrame)) {
        hasSampleFrame = true;
      } else {
        const fb: import("node:child_process").SpawnSyncReturns<NonSharedBuffer> = spawnSync(
          ffmpeg,
          ["-nostdin", "-v", "error", "-y", "-i", options.sourcePath, "-frames:v", "1", "-update", "1", testInFrame],
          { windowsHide: true, timeout: 20_000 },
        );
        hasSampleFrame = fb.status === 0 && existsSync(testInFrame);
      }
    }

    // Build ordered candidate engines to test.
    // For a new version of a matched script, prefer the verified AI repair implementation.
    const aiRepairCandidate: CalibratedWatermarkProfile | null = options.repairScript?.trim()
      ? {
          ...baseProfile,
          mode: "ai-repair",
          removalPadPx: 2,
          alphaMapB64: null,
          repairScript: {
            sourceExt: options.sourceExt || (options.kind === "video" ? ".mp4" : ".png"),
            candidateName: options.candidateName || (options.kind === "video" ? "candidate.mp4" : "candidate.png"),
            code: options.repairScript,
          },
        }
      : null;

    const candidates: CalibratedWatermarkProfile[] = [];
    if (options.preferAiRepair && aiRepairCandidate) candidates.push(aiRepairCandidate);
    candidates.push(baseProfile);
    if (baseProfile.mode === "unblend") {
      candidates.push({
        ...baseProfile,
        mode: "delogo",
        removalPadPx: 2,
        alphaMapB64: null,
      });
    }
    if (!options.preferAiRepair && aiRepairCandidate) candidates.push(aiRepairCandidate);

    let lastReason: string = "Verification failed.";
    for (const candidateProfile of candidates) {
      const scriptSource: string = generateStaticWatermarkScriptSource(candidateProfile);
      writeFileSync(tempScriptPath, scriptSource, "utf8");

      options.onLog?.(
        `Verifying static script (${candidateProfile.name}, engine=${candidateProfile.mode}) against source…`,
      );
      const srcCheck: import("./model/script-check-result").ScriptCheckResult = await checkCustomWatermarkScript({
        scriptPath: tempScriptPath,
        inputPath: options.sourcePath,
        workDir: verifyDir,
        ...(options.signal !== undefined ? { signal: options.signal } : {}),
      });
      if (srcCheck.code !== 0 || srcCheck.status !== "matched") {
        lastReason = `Generated script did not match source media (${srcCheck.message || srcCheck.status}).`;
        options.onLog?.(`Verification retry: ${lastReason}`);
        continue;
      }

      options.onLog?.("Verifying static script skips cleaned output…");
      const clnCheck: import("./model/script-check-result").ScriptCheckResult = await checkCustomWatermarkScript({
        scriptPath: tempScriptPath,
        inputPath: options.cleanPath,
        workDir: verifyDir,
        ...(options.signal !== undefined ? { signal: options.signal } : {}),
      });
      if (clnCheck.code !== 2 || clnCheck.status !== "skipped") {
        lastReason = `Generated script false-positived on clean output (${clnCheck.message || clnCheck.status}).`;
        options.onLog?.(`Verification retry: ${lastReason}`);
        continue;
      }

      if (hasSampleFrame && candidateProfile.mode !== "ai-repair") {
        options.onLog?.(`Self-testing removal quality (${candidateProfile.mode})…`);
        const selfTest: { ok: boolean; afterDetected: boolean; afterContrast: number; message: string } =
          await runGeneratedScriptSelfTest({
            scriptPath: tempScriptPath,
            inputFramePath: testInFrame,
            outputFramePath: testOutFrame,
            workDir: verifyDir,
            ...(options.signal !== undefined ? { signal: options.signal } : {}),
          });
        if (!selfTest.ok) {
          lastReason = `Self-test (${candidateProfile.mode}) left residual watermark (detected=${selfTest.afterDetected}, contrast=${selfTest.afterContrast}).`;
          options.onLog?.(`Self-test rejected ${candidateProfile.mode}: ${lastReason}`);
          continue;
        }
        options.onLog?.(`Self-test passed (${candidateProfile.mode}, residual contrast=${selfTest.afterContrast}).`);
      }

      const description: string = `Static ${candidateProfile.mode} script v${candidateProfile.version} (${candidateProfile.refWidth}x${candidateProfile.refHeight}, ${candidateProfile.anchor}).`;
      return {
        ok: true,
        name: candidateProfile.name,
        preferredSlug: inferWatermarkName(options.nameHint ?? "", candidateProfile.anchor).slug,
        description,
        scriptSource,
        mode: candidateProfile.mode,
      };
    }

    options.onLog?.(`Static script verification skipped: ${lastReason}`);
    return { ok: false, reason: lastReason };
  } finally {
    safeRm(verifyDir);
  }
}

/**
 * Calibrates, generates, self-verifies, and registers a new static watermark removal script in server/src/modules/watermark/scripts/.
 */
export async function autoExportWatermarkScript(options: {
  sourcePath: string;
  cleanPath: string;
  kind: WatermarkMediaKind;
  workDir: string;
  mediaSize?: { width: number | null; height: number | null };
  nameHint?: string;
  repairScript?: string;
  sourceExt?: string;
  candidateName?: string;
  repoRoot?: string;
  signal?: AbortSignal;
  onPhase?: (phase: string) => void;
  onLog?: (msg: string) => void;
}): Promise<AutoExportScriptResult> {
  const repoRoot: string = options.repoRoot ?? DEFAULT_REPO_ROOT;
  const prepared: PreparedWatermarkScript = await prepareWatermarkScript({ ...options, targetVersion: 1 });
  if (!prepared.ok || !prepared.scriptSource || !prepared.name) {
    return { exported: false, reason: prepared.reason ?? "Static script verification failed." };
  }

  const registered: import("@/modules/watermark/domain/custom-scripts").CustomWatermarkScript =
    registerExportedWatermarkScript(
      {
        name: prepared.name,
        description: prepared.description ?? `Auto-exported static script (${prepared.name}).`,
        scriptSource: prepared.scriptSource,
        ...(prepared.preferredSlug ? { preferredSlug: prepared.preferredSlug } : {}),
      },
      repoRoot,
    );

  if (!existsSync(join(repoRoot, registered.scriptFile))) {
    return { exported: false, reason: "Registered script file could not be verified on disk." };
  }
  options.onLog?.(`Auto-exported static script ${registered.id} (${registered.name}) → ${registered.scriptFile}`);
  return { exported: true, script: registered };
}
