#!/usr/bin/env node
/**
 * Static watermark removal script: Gemini (v3)
 * Engine: ai-repair | Reference: 1080x1920 (bottom-right)
 * Generated: 2026-12-18T04:40:31.603Z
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
import { copyFileSync, linkSync, unlinkSync } from "node:fs";
import { inflateSync } from "node:zlib";

const EXIT_OK = 0;
const EXIT_ERROR = 1;
const EXIT_SKIPPED = 2;
const WATERMARK_STEP_PREFIX = "WATERMARK_STEP ";
const IMAGE_EXTENSIONS = new Set([".png", ".jpg", ".jpeg", ".webp", ".bmp", ".tif", ".tiff"]);

const PROFILE = {
  "version": 3,
  "name": "Gemini",
  "generatedAt": "2026-12-18T04:40:31.603Z",
  "refWidth": 1080,
  "refHeight": 1920,
  "anchor": "bottom-right",
  "box": {
    "x": 862,
    "y": 1693,
    "w": 84,
    "h": 98
  },
  "removalPadPx": 2,
  "anchorMetrics": {
    "shortSide": 1080,
    "marginXFrac": 0.12407407407407407,
    "marginYFrac": 0.11944444444444445,
    "wFrac": 0.07777777777777778,
    "hFrac": 0.09074074074074075,
    "rx": 0.7981481481481482,
    "ry": 0.8817708333333333,
    "rw": 0.07777777777777778,
    "rh": 0.051041666666666666
  },
  "mode": "ai-repair",
  "polarity": 1,
  "sigW": 41,
  "sigH": 48,
  "signedTemplateB64": "eJw1lduP7MQRxqv63rbHZ7kkSIQHEsRRIl4QvCAQIB0lUXgIEiQShJMdj29tz+zlLFoIIVKU/zgSUhT2zI6rULUXz8gaearL9X3d9SsEY7T31nhrNSAAAAIzADHxPTMiIsjXaa1NCEUVQ+GN1gioEXIoM5PEaVCA6Ky3NsRQhFgE5xCQlhM8RBIwEGulCFBpRGV8jCF4Z5xWjkiCFDACEzIRMpwYCJAA2BpljTPWGmMYlFKKc71AJGkZmBYAkgTGeuetc8e3XyelAfO/udLTwrKClVSEGrTWrvDxh92nJ20k2cILc64DGZnEEmRAQKNdDHFpkzPILPnkgiwoq1vFyQPtg3vnq+E1DZImZyUSUcwIRLDkhbCgQkXpfPvxSeeyVi2YkwKgEu/lFwPp+zf37fbpIqZj1s2w0LpdcqOsigjMXdOenw9vPtc5W84lTlLWsyrMVf3vg9150zYzIZzkEa1bBLzKXctBi3e/TO3fm66bnvyg8OcYOR1ijJK3olYueAdj12y7tm1ufy0b8XBR3lFCIPHa+KK+/1s7Dv3Yj01/HYhRiT0Mp5yTQWntQhFCdfzznOb9vJ9T3479Ucnxyk4T0MLAiNr7Ikb7l6t9SuM0pXEeh8vB32ulZW+IltPCqKx2m7JUob9J6XCY5nma5mkabq4f3+my0ggqbydaG4v6DN9+dn09TPtZAtM+TePF4ds/3GvjrA9GrHY+1iW8NH9/cXF5OEyHw+Gw30/DOKddczm8cQp1DA55IRfs/auf/+t2GqbDYTzsU0pp6lPfjd3uvL/44jcGg1PIbPnx7t/fXKRtN+2nw0GkDEMauv5ibNumma66j35htQKunnzz3e3F1HbdNI9DGoZRPinNl3O3ffr0vL+anz42ipcyqpe3//nHNM7jPE7zOPcpTdM0DfuxH7vpuvnV/dEqi1xvquronnx3O4uFwzD2bdt24uSu2V999boO1qBSTPVZXTr7/xc+u+7HIfVNn7q+7fqh67qLZ2+d0HhnrUGiF8+qELS3d79NY5+6Xdd2bdenbttcfrlhdCHGEL0h2mw2IVij9Y91N3RD0++Gbkxj2139nnQh/NhsqsojZOQwGhf0pk9D026bfpyG6ebdY4yxqs8evfCoLh1AXZbeAGpviwXnvuva3TB0u6uPjj5674ti86guo0beFNFb75wvNgW+ktq23fXnzbNPnhvvlHXBlmUVvFNUb6rSFYUPsYjx7q2bttvttmN7Mto4lINflDEES1yVZVlsiljEwjv341/nttnuvn4lHy1pN7Q+BKMI67KsihirwjlrlLI3qWmnP97zihBGMC54CwtURRmKGLwxCrXSz9+fx/F6sYzSdgIGNGiQT7ypq6ouojEOlDYuHG/T+CkbhbzwSRqFWUnrUPmoLssyWq+0Aa0V/Gk//k76L4NByKMRpcvK6qysRQcLQpT26p9fO6ty6AonJZQwUJVlEa3WivLAsPa/z66fP7ADMONYASjFZVWWQWdYMjKiW9778LiCTmDDJF0oC711xlhhjAwTFOQQQ8bjStI8nqRnjNGYiSDlKK0yLKXtVytZtJNwV5Q+BCIBL5BjAFYlUpMiooUlgaA/M5wASK+EJ2ENmByd0Z1Zr9YMAktxQ2qiXKR4vSDRSUTJXFxrx+XhbaxyWZBnlVS0LHnMrKMG87TKlAUlLot8RcgqP/wJ+G1knw==",
  "activeMaskB64": "eJzd1EsOwCAIRVHv/jfdWT8K9ZJoB33jEyMKtPbrwGJIATppIRKClBaCkyAlUuIgfaxLZOAiGbKRpuxJX9nNzt15qlMzKsu2Dym/JmajTJ3unkrj6lG4pIVT5xeAh6UlpdyGjftV1l9nR4EHPLoB0Q==",
  "expectedContrast": 21.96,
  "minContrast": 6.15
};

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
  process.stderr.write(WATERMARK_STEP_PREFIX + JSON.stringify({ id, message }) + "\n");
}

function emitResult(opts, payload, code) {
  if (opts.json) {
    process.stdout.write(JSON.stringify(payload, null, 2) + "\n");
  } else if (payload.message) {
    const stream = code === EXIT_ERROR ? process.stderr : process.stdout;
    stream.write(payload.message + "\n");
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
    args.push("-i", filePath, "-frames:v", "1", "-vf", `crop=${rw}:${rh}:${rx}:${ry}:exact=1`, "-f", "rawvideo", "-pix_fmt", "rgb24", "pipe:1");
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

const EMBEDDED_REPAIR_MJS = "import { spawnSync } from \"node:child_process\";\nimport { dirname } from \"node:path\";\nimport { fileURLToPath } from \"node:url\";\n\nconst cwd = dirname(fileURLToPath(import.meta.url));\nconst res = spawnSync(process.env.FFMPEG_PATH || \"ffmpeg\", [\"-nostdin\",\"-v\",\"error\",\"-y\",\"-i\",\"source.mp4\",\"-vf\",\"delogo=x=855:y=1690:w=89:h=99,format=yuv420p\",\"-c:v\",\"libx264\",\"-crf\",\"16\",\"-preset\",\"medium\",\"-c:a\",\"copy\",\"candidate.mp4\"], { cwd, stdio: \"inherit\" });\nif (res.status !== 0) process.exit(res.status ?? 1);\n";
const EMBEDDED_SOURCE_EXT = ".mp4";
const EMBEDDED_CANDIDATE_NAME = "candidate.mp4";

function moveFileSafe(src, dst) {
  try {
    renameSync(src, dst);
  } catch {
    const tmp = joinPath(dirname(dst), `.${basename(dst)}.partial${extname(dst)}`);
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
  const vf = isImageOut ? `delogo=x=${dx}:y=${dy}:w=${dw}:h=${dh}` : `delogo=x=${dx}:y=${dy}:w=${dw}:h=${dh},format=yuv420p`;
  const tmpOut = joinPath(dirname(outputPath), `.${basename(outputPath)}.partial${ext}`);
  await encodeOutput(["-nostdin", "-v", "error", "-y", "-i", inputPath, "-vf", vf, "-map", "0:v:0"], isImageOut, ext, tmpOut, outputPath);
}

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

  emitStep(opts, "inspect", `Inspecting ${basename(inputPath)}`);
  let meta;
  try {
    meta = await probeMedia(inputPath);
  } catch (err) {
    return emitResult(opts, { status: "error", message: err.message }, EXIT_ERROR);
  }

  emitStep(opts, "detect", `Checking for ${PROFILE.name} watermark (${meta.width}x${meta.height})`);
  const det = await detectWatermark(inputPath, meta);
  if (!det.detected) {
    return emitResult(opts, {
      status: "skipped",
      reason: "watermark-not-detected",
      message: `Skipped: ${PROFILE.name} watermark was not detected in ${basename(inputPath)} (ncc=${det.ncc}, contrast=${det.contrast}).`,
      details: det,
    }, EXIT_SKIPPED);
  }

  if (opts.checkOnly) {
    return emitResult(opts, {
      status: "matched",
      message: `Matched ${PROFILE.name} watermark (${PROFILE.mode}, v${PROFILE.version}) in ${basename(inputPath)} (ncc=${det.ncc}).`,
      details: {
        profile: PROFILE.name,
        version: PROFILE.version,
        mode: PROFILE.mode,
        dimensions: `${meta.width}x${meta.height}`,
        detection: det,
      },
    }, EXIT_OK);
  }

  activeTempDir = mkdtempSync(joinPath(tmpdir(), "wm-static-"));
  try {
    emitStep(opts, "render", `Removing ${PROFILE.name} watermark (${PROFILE.mode})`);
    await renderCleanMedia(inputPath, outputPath, meta, det.box, activeTempDir);

    emitStep(opts, "verify", "Verifying clean output");
    const outMeta = await probeMedia(outputPath);
    if (outMeta.width !== meta.width || outMeta.height !== meta.height) {
      throw new Error("Output dimensions did not match input.");
    }
    const post = await detectWatermark(outputPath, outMeta);

    emitStep(opts, "publish", `Saved clean output to ${basename(outputPath)}`);
    return emitResult(opts, {
      status: "cleaned",
      message: `Cleaned ${PROFILE.name} watermark from ${basename(inputPath)} using static script (${PROFILE.mode}, v${PROFILE.version}).`,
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
  process.stderr.write((err instanceof Error ? err.message : String(err)) + "\n");
  process.exit(EXIT_ERROR);
});
