#!/usr/bin/env node
/**
 * Dedicated Google Flow Gemini watermark removal script (Video + Image).
 *
 * Removes the stationary semi-transparent white 4-pointed Gemini sparkle icon
 * from the bottom-right corner of Google Flow videos and still images across all
 * resolutions and orientations up to 4K (240px min side, up to 4096px max side)
 * using native FFmpeg inverse alpha compositing (`lut2`) plus tight perimeter
 * cleanup (`gblur` for video, `median` for image + `maskedmerge`) strictly inside
 * the icon mask.
 *
 * Localization pipeline:
 *   1. Exact calibrated profile fast-path for verified 720x1280 portrait videos.
 *   2. Proportional Google Flow candidate (scaled by min(width, height)) with
 *      gradient-locked 1-pixel coordinate/size refinement.
 *   3. Adaptive multi-scale coarse-to-fine search across the bottom-right corner
 *      for any resolution/aspect ratio where icon size or margin differs.
 *
 * Usage:
 *   node web/scripts/remove-google-flow-watermark.mjs <inputMedia> <outputMedia> [options]
 *
 * Options:
 *   -i, --input <path>    Input video or image path (alternative to positional arg 1)
 *   -o, --output <path>   Output video or image path (alternative to positional arg 2)
 *   -f, --overwrite       Overwrite output file if it already exists
 *   --check-only          Validate geometry and detect the icon without writing output
 *   --json                Emit structured JSON result on stdout
 *   --progress            Emit structured activity events on stderr
 *   -h, --help            Show help
 *
 * Exit codes:
 *   0  Success (watermark removed and verified, or matched in --check-only mode)
 *   2  Skipped / no match (unsupported resolution or expected icon not detected)
 *   1  Error (invalid args, missing input/tools, FFmpeg failure, or verification failure)
 */

import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  renameSync,
  rmSync,
  statSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, extname, join, resolve } from "node:path";

const EXIT_OK = 0;
const EXIT_ERROR = 1;
const EXIT_NO_MATCH = 2;

const FFMPEG_BIN = process.env.FFMPEG_PATH || "ffmpeg";
const FFPROBE_BIN = process.env.FFPROBE_PATH || "ffprobe";
const FFMPEG_THREADS = process.env.WATERMARK_FFMPEG_THREADS || "2";
const FFMPEG_X264_PRESET = process.env.WATERMARK_X264_PRESET || "veryfast";

// Supported video bounds: any aspect ratio / orientation up to 4K (UHD 3840x2160, DCI 4096x2160, portrait 2160x3840/2160x4096, square up to 4096x4096)
const MIN_VIDEO_DIM = 240;
const MAX_VIDEO_DIM = 4096;

/**
 * Alpha encoding scale for FFmpeg `lut2` (uint8 pixel value = round(alpha * ALPHA_SCALE)).
 * Scale 500 supports alpha up to 0.51 with 0.002 step precision.
 */
const ALPHA_SCALE = 500;
const DEFAULT_PEAK_ALPHA = 0.301;

/**
 * Calibrated top-right 24x24 quadrant of the 48x48 Google Flow Gemini star
 * alpha map, scaled by ALPHA_SCALE (500 -> peak ~150 = 0.300 opacity).
 * Calibrated from 454 smooth frames across 4 original 720x1280 Google Flow videos
 * and cross-checked against pure-black fade-out frames (0.0020 MAE), D4-symmetrized.
 */
const STAR_48_TOP_RIGHT_QUADRANT = [
  [127, 9, 3, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  [146, 36, 4, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  [144, 88, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  [151, 129, 7, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  [149, 147, 43, 5, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  [150, 151, 100, 6, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  [150, 151, 143, 29, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  [152, 149, 146, 90, 5, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  [152, 150, 150, 144, 34, 5, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  [151, 150, 150, 150, 114, 15, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  [151, 150, 150, 151, 151, 69, 5, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  [152, 151, 151, 150, 151, 141, 31, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  [152, 151, 151, 150, 151, 151, 124, 29, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  [151, 151, 151, 151, 151, 149, 145, 113, 4, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  [151, 151, 151, 151, 151, 151, 150, 152, 89, 8, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  [151, 151, 151, 151, 151, 153, 151, 152, 149, 89, 4, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  [151, 151, 151, 151, 151, 151, 151, 151, 152, 152, 113, 29, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  [151, 151, 151, 151, 151, 151, 151, 151, 151, 150, 145, 124, 31, 5, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  [150, 150, 150, 150, 151, 151, 151, 151, 153, 151, 149, 151, 141, 69, 15, 5, 0, 0, 0, 0, 0, 0, 0, 0],
  [150, 150, 150, 150, 150, 151, 151, 151, 151, 151, 151, 151, 151, 151, 114, 34, 5, 0, 0, 0, 0, 0, 0, 0],
  [150, 150, 150, 150, 150, 150, 151, 151, 151, 151, 151, 150, 150, 151, 150, 144, 90, 29, 6, 5, 0, 0, 0, 0],
  [150, 150, 150, 150, 150, 150, 151, 151, 151, 151, 151, 151, 151, 150, 150, 150, 146, 143, 100, 43, 7, 0, 4, 3],
  [150, 150, 150, 150, 150, 150, 151, 151, 151, 151, 151, 151, 151, 150, 150, 150, 149, 151, 151, 147, 129, 88, 36, 9],
  [150, 150, 150, 150, 150, 150, 151, 151, 151, 151, 151, 152, 152, 151, 151, 152, 152, 150, 150, 149, 151, 144, 146, 127],
];

/**
 * Calibrated D4-symmetric normalized star contour u(v) in [0, 1] calibrated from
 * the 720x1280 video footage and refined against the lossless 121px PNG star.
 * Used to render crisp, supersampled 1px anti-aliased alpha masks at ANY icon size up to 4K.
 */
const STAR_CONTOUR_V = [
  0.0, 0.0208, 0.0625, 0.1042, 0.1458, 0.1875, 0.2292, 0.2708, 0.3125, 0.3542,
  0.3958, 0.4375, 0.4792, 0.5208, 0.5625, 0.6042, 0.6458, 0.6875, 0.7292,
  0.7708, 0.8125, 0.8542, 0.8958, 0.9375, 0.9792, 1.0,
];
const STAR_CONTOUR_U = [
  1.0, 0.9917, 0.9037, 0.7887, 0.6993, 0.6238, 0.5614, 0.4982, 0.4536, 0.3982,
  0.3571, 0.3184, 0.2888, 0.252, 0.2249, 0.1979, 0.1718, 0.1463, 0.1273, 0.1095,
  0.0925, 0.0774, 0.0627, 0.0505, 0.0384, 0.02,
];

/**
 * Exact calibrated profiles verified directly from real Google Flow footage.
 * Other resolutions up to 4K are automatically localized via proportional +
 * multi-scale coarse-to-fine detection.
 */
const CALIBRATED_PROFILES = {
  "720x1280": {
    id: "google-flow-720x1280-portrait",
    width: 720,
    height: 1280,
    iconX: 576,
    iconY: 1136,
    iconSize: 48,
    useEmpirical48: true,
    peakAlpha: DEFAULT_PEAK_ALPHA,
    edgeBlurSigma: 2.2,
  },
  "1080x1920": {
    id: "google-flow-1080x1920-portrait",
    width: 1080,
    height: 1920,
    iconX: 864,
    iconY: 1704,
    iconSize: 72,
    useEmpirical48: false,
    peakAlpha: 0.288,
    edgeBlurSigma: 2.8,
  },
};

const DETECT_THRESHOLDS = {
  minCorrCalibrated: 0.75,
  minCorrAdaptive: 0.78,
  minAlpha: 0.14,
  maxAlpha: 0.50,
  minMedianFrameCorr: 0.45,
  minPositiveFrameRatio: 0.5,
};

const VERIFY_REMOVED_THRESHOLDS = {
  maxResidualAlpha: 0.05,
  maxResidualCorr: 0.70,
};

const ALPHA_PIX_FMT_RE = /^(rgba|bgra|argb|abgr|ya\d|yuva|gbrap|ayuv|pal8)/i;
const MP4_CONTAINERS = new Set([".mp4", ".m4v", ".mov"]);
const MP4_SAFE_AUDIO_CODECS = new Set(["aac", "mp3", "ac3", "eac3", "alac", "opus"]);
const HDR_TRANSFERS = new Set(["smpte2084", "arib-std-b67"]);

// Active child process & temp paths tracked for clean SIGINT/SIGTERM teardown
let activeChild = null;
const cleanupPaths = new Set();

function cleanupTrackedPaths() {
  for (const p of cleanupPaths) {
    try {
      rmSync(p, { recursive: true, force: true });
    } catch {
      // ignore cleanup error
    }
  }
  cleanupPaths.clear();
}

function handleTerminationSignal(signal) {
  if (activeChild && activeChild.exitCode === null && activeChild.signalCode === null) {
    try {
      activeChild.kill("SIGKILL");
    } catch {
      // ignore kill error
    }
  }
  cleanupTrackedPaths();
  process.exit(signal === "SIGINT" ? 130 : 143);
}

process.once("SIGINT", () => handleTerminationSignal("SIGINT"));
process.once("SIGTERM", () => handleTerminationSignal("SIGTERM"));

function printHelp() {
  console.log(`Usage:
  node web/scripts/remove-google-flow-watermark.mjs <inputMedia> <outputMedia> [options]

Options:
  -i, --input <path>    Input video or image path
  -o, --output <path>   Output video or image path
  -f, --overwrite       Overwrite output file if it already exists
  --check-only          Validate geometry and detect the icon without writing output
  --json                Emit structured JSON output on stdout
  --progress            Emit structured activity events on stderr
  -h, --help            Show this help message

Supported media & geometries:
  Videos (.mp4, .mov, .webm, .mkv, ...) and still images (.png, .jpg, .jpeg, .webp, .bmp, .tif)
  All unrotated resolutions & orientations from ${MIN_VIDEO_DIM}px min side up to 4K (${MAX_VIDEO_DIM}px max side).
  - Exact calibrated fast-path: 720x1280 video (48x48 icon at x=576, y=1136)
  - All other video & image resolutions up to 4K: proportional + adaptive multi-scale bottom-right detection

Exit codes:
  0  Success (cleaned media verified and published, or icon matched in --check-only mode)
  2  Skipped / no match (unsupported geometry or expected Gemini icon not detected)
  1  Error (invalid usage, missing files/tools, FFmpeg error, or verification failure)`);
}

function parseArgs(argv) {
  const opts = {
    input: null,
    output: null,
    overwrite: false,
    checkOnly: false,
    json: false,
    progress: false,
    help: false,
  };
  const positional = [];

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "-h" || arg === "--help") {
      opts.help = true;
    } else if (arg === "-f" || arg === "--overwrite") {
      opts.overwrite = true;
    } else if (arg === "--check-only") {
      opts.checkOnly = true;
    } else if (arg === "--json") {
      opts.json = true;
    } else if (arg === "--progress") {
      opts.progress = true;
    } else if (arg === "-i" || arg === "--input") {
      opts.input = argv[++i] ?? null;
    } else if (arg === "-o" || arg === "--output") {
      opts.output = argv[++i] ?? null;
    } else if (arg.startsWith("-")) {
      throw new Error(`Unknown option: ${arg}`);
    } else {
      positional.push(arg);
    }
  }

  if (!opts.input && positional.length >= 1) opts.input = positional[0];
  if (!opts.output && positional.length >= 2) opts.output = positional[1];
  return opts;
}

function emitResult(opts, payload, exitCode) {
  if (opts.json) {
    console.log(JSON.stringify(payload, null, 2));
  } else {
    const stream = exitCode === EXIT_ERROR ? console.error : console.log;
    stream(payload.message);
    if (payload.details) {
      for (const [k, v] of Object.entries(payload.details)) {
        if (v !== undefined && v !== null) {
          stream(`  ${k}: ${typeof v === "object" ? JSON.stringify(v) : v}`);
        }
      }
    }
  }
  process.exitCode = exitCode;
}

function emitStep(opts, id, message) {
  if (opts.progress) process.stderr.write(`WATERMARK_STEP ${JSON.stringify({ id, message })}\n`);
}

function runTool(bin, args, { binaryStdout = false } = {}) {
  return new Promise((resolveFn, rejectFn) => {
    const child = spawn(bin, args, {
      stdio: ["ignore", "pipe", "pipe"],
      windowsHide: true,
    });
    activeChild = child;
    const outChunks = [];
    const errChunks = [];
    let outBytes = 0;
    const maxBytes = 128 * 1024 * 1024;
    let overflowed = false;

    child.stdout.on("data", (chunk) => {
      outBytes += chunk.length;
      if (outBytes > maxBytes) {
        overflowed = true;
        child.kill("SIGKILL");
        return;
      }
      outChunks.push(chunk);
    });
    child.stderr.on("data", (chunk) => {
      errChunks.push(chunk);
    });
    child.once("error", (err) => {
      if (activeChild === child) activeChild = null;
      if (err && err.code === "ENOENT") {
        rejectFn(new Error(`Required executable not found on PATH: ${bin}`));
      } else {
        rejectFn(err);
      }
    });
    child.once("close", (code, signal) => {
      if (activeChild === child) activeChild = null;
      if (overflowed) {
        rejectFn(new Error(`${bin} output exceeded 128 MB buffer limit.`));
        return;
      }
      if (code !== 0) {
        const stderr = Buffer.concat(errChunks).toString("utf8").trim();
        rejectFn(new Error(`${bin} exited with code ${code ?? signal}: ${stderr}`));
        return;
      }
      const stdoutBuf = Buffer.concat(outChunks);
      resolveFn(binaryStdout ? stdoutBuf : stdoutBuf.toString("utf8"));
    });
  });
}

function extractRotationFromSideData(sideDataList) {
  if (!Array.isArray(sideDataList)) return 0;
  for (const sd of sideDataList) {
    if (typeof sd?.rotation === "number") {
      const norm = Math.abs(Math.round(sd.rotation)) % 360;
      if (norm !== 0) return norm;
    }
  }
  return 0;
}

async function probeMedia(filePath) {
  const stdout = await runTool(FFPROBE_BIN, [
    "-v", "error",
    "-show_streams",
    "-show_format",
    "-of", "json",
    filePath,
  ]);
  const data = JSON.parse(stdout);
  const streams = Array.isArray(data.streams) ? data.streams : [];
  const format = data.format || {};
  // Prefer primary video stream, ignoring embedded cover-art thumbnails (attached_pic)
  const video =
    streams.find((s) => s.codec_type === "video" && !s.disposition?.attached_pic) ||
    streams.find((s) => s.codec_type === "video");
  const audioStreams = streams.filter((s) => s.codec_type === "audio");

  if (!video) {
    throw new Error("Input file does not contain a video or image stream.");
  }

  let rotation = extractRotationFromSideData(video.side_data_list);
  if (rotation === 0 && video.tags && video.tags.rotate) {
    const parsed = Number(video.tags.rotate);
    if (Number.isFinite(parsed)) rotation = Math.abs(Math.round(parsed)) % 360;
  }

  const width = Number(video.width);
  const height = Number(video.height);
  const nbFrames = video.nb_frames ? Number(video.nb_frames) : null;
  const videoDuration = video.duration ? Number(video.duration) : null;
  const formatDuration = format.duration ? Number(format.duration) : null;
  const duration = videoDuration ?? formatDuration ?? null;

  const formatNames = String(format.format_name || "").split(",");
  const isImageFormat =
    formatNames.some((n) => n === "image2" || n.endsWith("_pipe")) ||
    (nbFrames !== null && nbFrames <= 1) ||
    (duration !== null && duration <= 0.08 && nbFrames === null);

  // For still images (e.g., EXIF-rotated JPEGs), ffprobe exposes displaymatrix rotation on the frame rather than the stream
  if (isImageFormat && rotation === 0) {
    try {
      const frameOut = await runTool(FFPROBE_BIN, [
        "-v", "error",
        "-select_streams", String(video.index),
        "-show_frames",
        "-read_intervals", "%+#1",
        "-show_entries", "frame_side_data=rotation",
        "-of", "json",
        filePath,
      ]);
      const frameData = JSON.parse(frameOut);
      const f0 = Array.isArray(frameData.frames) ? frameData.frames[0] : null;
      if (f0) {
        rotation = extractRotationFromSideData(f0.side_data_list);
      }
    } catch {
      // ignore frame side-data probe failure and keep stream-level rotation
    }
  }

  return {
    videoStreamIndex: Number.isInteger(video.index) ? video.index : 0,
    width,
    height,
    rotation,
    codecName: video.codec_name || null,
    pixFmt: video.pix_fmt || null,
    colorRange: video.color_range || null,
    colorSpace: video.color_space || null,
    colorTransfer: video.color_transfer || null,
    colorPrimaries: video.color_primaries || null,
    avgFrameRate: video.avg_frame_rate || null,
    rFrameRate: video.r_frame_rate || null,
    nbFrames: Number.isFinite(nbFrames) ? nbFrames : null,
    videoDuration: Number.isFinite(videoDuration) ? videoDuration : null,
    duration: Number.isFinite(duration) ? duration : null,
    bitRate: format.bit_rate ? Number(format.bit_rate) : null,
    formatName: format.format_name || null,
    isImageFormat,
    audioCount: audioStreams.length,
    audioCodecs: audioStreams.map((a) => String(a.codec_name || "").toLowerCase()),
    audio: audioStreams[0]
      ? {
          codecName: audioStreams[0].codec_name || null,
          sampleRate: audioStreams[0].sample_rate ? Number(audioStreams[0].sample_rate) : null,
          channels: audioStreams[0].channels ? Number(audioStreams[0].channels) : null,
          duration: audioStreams[0].duration ? Number(audioStreams[0].duration) : null,
        }
      : null,
  };
}

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

function roundEven(v) {
  return Math.round(v / 2) * 2;
}

function floorEven(v) {
  return Math.floor(v / 2) * 2;
}

function ceilEven(v) {
  return Math.ceil(v / 2) * 2;
}

function interpContourU(vAbs) {
  if (vAbs <= 0) return 1.0;
  if (vAbs >= 1) return 0.0;
  // Binary search in STAR_CONTOUR_V
  let lo = 0;
  let hi = STAR_CONTOUR_V.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (STAR_CONTOUR_V[mid] <= vAbs) lo = mid;
    else hi = mid;
  }
  const t = (vAbs - STAR_CONTOUR_V[lo]) / (STAR_CONTOUR_V[hi] - STAR_CONTOUR_V[lo]);
  return STAR_CONTOUR_U[lo] + t * (STAR_CONTOUR_U[hi] - STAR_CONTOUR_U[lo]);
}

// Cache normalized (0..1 coverage) star templates by size for speed during multi-scale search
const unitStarCache = new Map();

/**
 * Render an S x S Float64Array of unit star coverage in [0, 1] using 8x8 supersampling
 * from the calibrated D4-symmetric contour (or exact empirical 48x48 table when requested).
 */
function getUnitStarMap(size, { useEmpirical48 = false } = {}) {
  const key = useEmpirical48 && size === 48 ? "empirical48" : `s${size}`;
  if (unitStarCache.has(key)) return unitStarCache.get(key);

  if (useEmpirical48 && size === 48) {
    const half = 24;
    const full = new Float64Array(48 * 48);
    for (let r = 0; r < half; r++) {
      for (let c = 0; c < half; c++) {
        const val = STAR_48_TOP_RIGHT_QUADRANT[r][c] / (ALPHA_SCALE * DEFAULT_PEAK_ALPHA);
        full[r * 48 + (half + c)] = val;
        full[r * 48 + (half - 1 - c)] = val;
        full[(47 - r) * 48 + (half + c)] = val;
        full[(47 - r) * 48 + (half - 1 - c)] = val;
      }
    }
    unitStarCache.set(key, full);
    return full;
  }

  const ss = size <= 96 ? 8 : 4;
  const nSub = size * ss;
  const coords = new Float64Array(nSub);
  const uMax = new Float64Array(nSub);
  for (let i = 0; i < nSub; i++) {
    const c = Math.abs(((i + 0.5) / nSub) * 2.0 - 1.0);
    coords[i] = c;
    uMax[i] = interpContourU(c);
  }

  const out = new Float64Array(size * size);
  const invSS2 = 1.0 / (ss * ss);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let hits = 0;
      const y0 = y * ss;
      const x0 = x * ss;
      for (let sy = 0; sy < ss; sy++) {
        const vy = coords[y0 + sy];
        const uLimY = uMax[y0 + sy];
        for (let sx = 0; sx < ss; sx++) {
          const ux = coords[x0 + sx];
          if (ux <= uLimY && vy <= uMax[x0 + sx]) {
            hits++;
          }
        }
      }
      out[y * size + x] = hits * invSS2;
    }
  }

  unitStarCache.set(key, out);
  return out;
}

/**
 * Compute alpha map (values in 0..peakAlpha) for a resolved icon spec.
 */
function buildIconAlphaMap(spec) {
  const unit = getUnitStarMap(spec.iconSize, { useEmpirical48: Boolean(spec.useEmpirical48) });
  const alpha = new Float64Array(unit.length);
  const peak = spec.peakAlpha ?? DEFAULT_PEAK_ALPHA;
  for (let i = 0; i < unit.length; i++) {
    const v = unit[i] * peak;
    alpha[i] = v < 0.006 ? 0 : Math.min(0.5, v);
  }
  return alpha;
}

function dilateBinary(mask, w, h) {
  const out = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let hit = 0;
      for (let dy = -1; dy <= 1 && !hit; dy++) {
        const ny = y + dy;
        if (ny < 0 || ny >= h) continue;
        for (let dx = -1; dx <= 1; dx++) {
          const nx = x + dx;
          if (nx >= 0 && nx < w && mask[ny * w + nx]) {
            hit = 1;
            break;
          }
        }
      }
      out[y * w + x] = hit;
    }
  }
  return out;
}

function erodeBinary(mask, w, h) {
  const out = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let all = 1;
      for (let dy = -1; dy <= 1 && all; dy++) {
        const ny = y + dy;
        if (ny < 0 || ny >= h) {
          all = 0;
          break;
        }
        for (let dx = -1; dx <= 1; dx++) {
          const nx = x + dx;
          if (nx < 0 || nx >= w || !mask[ny * w + nx]) {
            all = 0;
            break;
          }
        }
      }
      out[y * w + x] = all;
    }
  }
  return out;
}

/**
 * Compute repair patch bounds containing the icon + small padding.
 * Videos enforce even-aligned coordinates/dimensions for yuv420p chroma alignment;
 * images work in full-res rgb24 so arbitrary/odd dimensions are supported directly.
 */
function computePatchGeometry(mediaW, mediaH, iconX, iconY, iconSize, { isImage = false } = {}) {
  const pad = clamp(roundEven(Math.max(4, iconSize * 0.08)), 4, 12);
  if (isImage) {
    const px = Math.max(0, iconX - pad);
    const py = Math.max(0, iconY - pad);
    const px2 = Math.min(mediaW, iconX + iconSize + pad);
    const py2 = Math.min(mediaH, iconY + iconSize + pad);
    return {
      patchX: px,
      patchY: py,
      patchW: px2 - px,
      patchH: py2 - py,
      iconOffsetX: iconX - px,
      iconOffsetY: iconY - py,
    };
  }

  let px = floorEven(Math.max(0, iconX - pad));
  let py = floorEven(Math.max(0, iconY - pad));
  let px2 = ceilEven(Math.min(mediaW, iconX + iconSize + pad));
  let py2 = ceilEven(Math.min(mediaH, iconY + iconSize + pad));

  if (px2 > mediaW) px2 = floorEven(mediaW);
  if (py2 > mediaH) py2 = floorEven(mediaH);
  return {
    patchX: px,
    patchY: py,
    patchW: px2 - px,
    patchH: py2 - py,
    iconOffsetX: iconX - px,
    iconOffsetY: iconY - py,
  };
}

/**
 * Generate raw YUV420p buffers for:
 *  1) alpha.yuv: scaled alpha map (val = round(alpha * 500)) for FFmpeg `lut2`
 *  2) ring.yuv:  2-3px feathered perimeter mask for FFmpeg `maskedmerge`
 */
function buildRepairMaskBuffers(spec) {
  const S = spec.iconSize;
  const PW = spec.patchW;
  const PH = spec.patchH;
  const ox = spec.iconOffsetX;
  const oy = spec.iconOffsetY;
  const alphaIcon = buildIconAlphaMap(spec);

  const aY = new Float64Array(PW * PH);
  const starBin = new Uint8Array(PW * PH);
  for (let y = 0; y < S; y++) {
    const py = y + oy;
    if (py < 0 || py >= PH) continue;
    for (let x = 0; x < S; x++) {
      const px = x + ox;
      if (px < 0 || px >= PW) continue;
      const v = alphaIcon[y * S + x];
      const idx = py * PW + px;
      aY[idx] = v;
      if (v > 0.006) starBin[idx] = 1;
    }
  }

  const uvW = PW / 2;
  const uvH = PH / 2;
  const alphaYBytes = new Uint8Array(PW * PH);
  for (let i = 0; i < PW * PH; i++) {
    alphaYBytes[i] = Math.min(255, Math.max(0, Math.round(aY[i] * ALPHA_SCALE)));
  }
  const alphaUVBytes = new Uint8Array(uvW * uvH);
  for (let uy = 0; uy < uvH; uy++) {
    for (let ux = 0; ux < uvW; ux++) {
      const avg =
        0.25 *
        (aY[2 * uy * PW + 2 * ux] +
          aY[2 * uy * PW + 2 * ux + 1] +
          aY[(2 * uy + 1) * PW + 2 * ux] +
          aY[(2 * uy + 1) * PW + 2 * ux + 1]);
      alphaUVBytes[uy * uvW + ux] = Math.min(255, Math.max(0, Math.round(avg * ALPHA_SCALE)));
    }
  }
  const alphaBuf = Buffer.concat([
    Buffer.from(alphaYBytes),
    Buffer.from(alphaUVBytes),
    Buffer.from(alphaUVBytes),
  ]);

  const dil1 = dilateBinary(starBin, PW, PH);
  const ero1 = erodeBinary(starBin, PW, PH);
  const dil2 = dilateBinary(dil1, PW, PH);
  const dil3 = dilateBinary(dil2, PW, PH);
  const ero2 = erodeBinary(ero1, PW, PH);
  const ero3 = erodeBinary(ero2, PW, PH);

  const ringYBytes = new Uint8Array(PW * PH);
  for (let i = 0; i < PW * PH; i++) {
    if (dil1[i] && !ero1[i]) {
      ringYBytes[i] = 255;
    } else if (dil2[i] && !dil1[i]) {
      ringYBytes[i] = 255;
    } else if (ero1[i] && !ero2[i]) {
      ringYBytes[i] = 255;
    } else if (S >= 60 && ero2[i] && !ero3[i]) {
      ringYBytes[i] = 160;
    } else if (S >= 60 && dil3[i] && !dil2[i]) {
      ringYBytes[i] = 160;
    } else {
      ringYBytes[i] = 0;
    }
  }
  const ringUVBytes = new Uint8Array(uvW * uvH);
  for (let uy = 0; uy < uvH; uy++) {
    for (let ux = 0; ux < uvW; ux++) {
      ringUVBytes[uy * uvW + ux] = Math.max(
        ringYBytes[2 * uy * PW + 2 * ux],
        ringYBytes[2 * uy * PW + 2 * ux + 1],
        ringYBytes[(2 * uy + 1) * PW + 2 * ux],
        ringYBytes[(2 * uy + 1) * PW + 2 * ux + 1],
      );
    }
  }
  const ringBuf = Buffer.concat([
    Buffer.from(ringYBytes),
    Buffer.from(ringUVBytes),
    Buffer.from(ringUVBytes),
  ]);

  return { alphaBuf, ringBuf };
}

/**
 * Generate raw RGB24 buffers for still-image repair:
 *  1) alpha.rgb: scaled alpha map (R=G=B=round(alpha * 500)) for FFmpeg `lut2`
 *  2) ring.rgb:  tight 2px boundary ring for FFmpeg `median=radius=1` + `maskedmerge`
 */
function buildImageRepairMaskBuffers(spec) {
  const S = spec.iconSize;
  const PW = spec.patchW;
  const PH = spec.patchH;
  const ox = spec.iconOffsetX;
  const oy = spec.iconOffsetY;
  const alphaIcon = buildIconAlphaMap(spec);

  const aVal = new Float64Array(PW * PH);
  const starBin = new Uint8Array(PW * PH);
  for (let y = 0; y < S; y++) {
    const py = y + oy;
    if (py < 0 || py >= PH) continue;
    for (let x = 0; x < S; x++) {
      const px = x + ox;
      if (px < 0 || px >= PW) continue;
      const v = alphaIcon[y * S + x];
      const idx = py * PW + px;
      aVal[idx] = v;
      if (v > 0.006) starBin[idx] = 1;
    }
  }

  const dil1 = dilateBinary(starBin, PW, PH);
  const ero1 = erodeBinary(starBin, PW, PH);

  const alphaRgb = Buffer.allocUnsafe(PW * PH * 3);
  const ringRgb = Buffer.allocUnsafe(PW * PH * 3);
  for (let i = 0; i < PW * PH; i++) {
    const aByte = Math.min(255, Math.max(0, Math.round(aVal[i] * ALPHA_SCALE)));
    const rByte = dil1[i] && !ero1[i] ? 255 : 0;
    const j = i * 3;
    alphaRgb[j] = aByte;
    alphaRgb[j + 1] = aByte;
    alphaRgb[j + 2] = aByte;
    ringRgb[j] = rByte;
    ringRgb[j + 1] = rByte;
    ringRgb[j + 2] = rByte;
  }

  return { alphaBuf: alphaRgb, ringBuf: ringRgb };
}

function solve3x3(A, b) {
  const M = [
    [A[0][0], A[0][1], A[0][2], b[0]],
    [A[1][0], A[1][1], A[1][2], b[1]],
    [A[2][0], A[2][1], A[2][2], b[2]],
  ];
  for (let col = 0; col < 3; col++) {
    let pivot = col;
    for (let row = col + 1; row < 3; row++) {
      if (Math.abs(M[row][col]) > Math.abs(M[pivot][col])) pivot = row;
    }
    if (pivot !== col) {
      const tmp = M[col];
      M[col] = M[pivot];
      M[pivot] = tmp;
    }
    const diag = M[col][col];
    if (Math.abs(diag) < 1e-12) return [0, 0, 0];
    for (let row = col + 1; row < 3; row++) {
      const factor = M[row][col] / diag;
      for (let k = col; k < 4; k++) M[row][k] -= factor * M[col][k];
    }
  }
  const x = [0, 0, 0];
  for (let row = 2; row >= 0; row--) {
    let sum = M[row][3];
    for (let k = row + 1; k < 3; k++) sum -= M[row][k] * x[k];
    x[row] = sum / M[row][row];
  }
  return x;
}

/**
 * Sample up to `maxSamples` evenly spaced grayscale frames (or 1 frame for still images)
 * of a cropped (and optionally scaled) region.
 */
async function sampleGrayFrames(
  filePath,
  meta,
  cropX,
  cropY,
  cropW,
  cropH,
  outW,
  outH,
  maxSamples,
) {
  const isImage = Boolean(meta.isImageFormat);
  const vfParts = [];
  if (!isImage) {
    const safeDur = meta.duration && meta.duration > 0.2 ? meta.duration : 6.0;
    const sampleFps = Math.max(0.5, Math.min(6, maxSamples / safeDur));
    vfParts.push(`fps=${sampleFps.toFixed(3)}`);
  }
  // Use exact=1 so FFmpeg never silently rounds odd crop coordinates on yuv420p inputs
  vfParts.push(`crop=${cropW}:${cropH}:${cropX}:${cropY}:exact=1`);
  if (outW !== cropW || outH !== cropH) {
    vfParts.push(`scale=${outW}:${outH}:flags=area`);
  }

  const raw = await runTool(
    FFMPEG_BIN,
    [
      "-threads", "1",
      "-v", "error",
      "-i", filePath,
      "-map", `0:${meta.videoStreamIndex ?? 0}`,
      "-vf", vfParts.join(","),
      "-frames:v", String(isImage ? 1 : maxSamples),
      "-f", "rawvideo",
      "-pix_fmt", "gray",
      "-",
    ],
    { binaryStdout: true },
  );

  const frameSize = outW * outH;
  const nFrames = Math.floor(raw.length / frameSize);
  if (nFrames === 0) {
    throw new Error("Could not decode any frames during watermark detection.");
  }
  return { raw, nFrames, width: outW, height: outH };
}

/**
 * Evaluate watermark template match for an icon at (ox, oy, iconSize) inside a decoded grayscale buffer.
 */
function scoreCandidateInBuffer(raw, nFrames, bufW, bufH, ox, oy, iconSize, { useEmpirical48 = false } = {}) {
  const S = iconSize;
  const pad = Math.max(6, Math.round(S * 0.16));
  const rx0 = Math.max(0, ox - pad);
  const ry0 = Math.max(0, oy - pad);
  const rx1 = Math.min(bufW, ox + S + pad);
  const ry1 = Math.min(bufH, oy + S + pad);

  if (ox < 0 || oy < 0 || ox + S > bufW || oy + S > bufH) {
    return null;
  }

  // Border ring pixels strictly outside [ox..ox+S-1, oy..oy+S-1] inside [rx0..rx1-1, ry0..ry1-1]
  const borderPixels = [];
  const XtX = [
    [0, 0, 0],
    [0, 0, 0],
    [0, 0, 0],
  ];
  const marginGap = Math.max(2, Math.round(S * 0.04));
  const inX0 = ox - marginGap;
  const inY0 = oy - marginGap;
  const inX1 = ox + S + marginGap;
  const inY1 = oy + S + marginGap;

  // Stride border slightly on huge 4K ROIs to keep 3x3 fit instant
  const bStep = S > 96 ? 2 : 1;
  for (let y = ry0; y < ry1; y += bStep) {
    for (let x = rx0; x < rx1; x += bStep) {
      if (y < inY0 || y >= inY1 || x < inX0 || x >= inX1) {
        const lx = x - rx0;
        const ly = y - ry0;
        borderPixels.push([lx, ly, y * bufW + x]);
        XtX[0][0] += 1;
        XtX[0][1] += lx;
        XtX[0][2] += ly;
        XtX[1][1] += lx * lx;
        XtX[1][2] += lx * ly;
        XtX[2][2] += ly * ly;
      }
    }
  }
  if (borderPixels.length < 16) return null;
  XtX[1][0] = XtX[0][1];
  XtX[2][0] = XtX[0][2];
  XtX[2][1] = XtX[1][2];

  const A = getUnitStarMap(S, { useEmpirical48 });
  let aMean = 0;
  for (let i = 0; i < S * S; i++) aMean += A[i];
  aMean /= S * S;
  const Az = new Float64Array(S * S);
  let aNormSq = 0;
  for (let i = 0; i < S * S; i++) {
    Az[i] = A[i] - aMean;
    aNormSq += Az[i] * Az[i];
  }
  const aNorm = Math.sqrt(aNormSq);

  const frameSize = bufW * bufH;
  const num = new Float64Array(S * S);
  const den = new Float64Array(S * S);
  const frameCorrs = [];
  let informativeFrames = 0;
  const offX = ox - rx0;
  const offY = oy - ry0;

  for (let f = 0; f < nFrames; f++) {
    const base = f * frameSize;
    let sumY = 0;
    let sumXY = 0;
    let sumYY = 0;
    let sumY2 = 0;
    for (let k = 0; k < borderPixels.length; k++) {
      const [lx, ly, idx] = borderPixels[k];
      const v = raw[base + idx];
      sumY += v;
      sumXY += lx * v;
      sumYY += ly * v;
      sumY2 += v * v;
    }
    const nb = borderPixels.length;
    const meanB = sumY / nb;
    // Skip near-clipped white frames where a 30% white overlay has <5 levels of contrast
    if (255 - meanB < 18) continue;

    informativeFrames++;
    const varB = Math.max(0, sumY2 / nb - meanB * meanB);
    const weight = 1.0 / (varB + 25.0);
    const [c0, c1, c2] = solve3x3(XtX, [sumY, sumXY, sumYY]);

    const ei = new Float64Array(S * S);
    let eiMean = 0;
    for (let y = 0; y < S; y++) {
      const ly = y + offY;
      const bufRow = base + (oy + y) * bufW + ox;
      const row48 = y * S;
      for (let x = 0; x < S; x++) {
        const lx = x + offX;
        const obs = raw[bufRow + x];
        const bg = c0 + c1 * lx + c2 * ly;
        const r = obs - bg;
        const rawD = 255 - bg;
        const idx = row48 + x;
        if (rawD >= 12) {
          const d = Math.min(255, rawD);
          const e = r / d;
          ei[idx] = e;
          eiMean += e;
          num[idx] += weight * r * d;
          den[idx] += weight * d * d;
        }
      }
    }
    eiMean /= S * S;
    let dot = 0;
    let eNormSq = 0;
    for (let i = 0; i < S * S; i++) {
      const ez = ei[i] - eiMean;
      dot += ez * Az[i];
      eNormSq += ez * ez;
    }
    frameCorrs.push(dot / (Math.sqrt(eNormSq) * aNorm + 1e-9));
  }

  if (informativeFrames === 0) {
    return {
      sampledFrames: nFrames,
      informativeFrames: 0,
      corr: 0,
      gradCorr: 0,
      estAlpha: 0,
      medianFrameCorr: 0,
      positiveFrameRatio: 0,
    };
  }

  let eMean = 0;
  let intSum = 0;
  let intCount = 0;
  let outSum = 0;
  let outCount = 0;
  const E = new Float64Array(S * S);
  for (let i = 0; i < S * S; i++) {
    const val = den[i] > 1e-6 ? num[i] / den[i] : 0;
    E[i] = val;
    eMean += val;
    if (A[i] > 0.85 && den[i] > 1e-6) {
      intSum += val;
      intCount++;
    } else if (A[i] < 0.02 && den[i] > 1e-6) {
      outSum += val;
      outCount++;
    }
  }
  eMean /= S * S;

  let dot = 0;
  let eNormSq = 0;
  for (let i = 0; i < S * S; i++) {
    const ez = E[i] - eMean;
    dot += ez * Az[i];
    eNormSq += ez * ez;
  }
  const corr = dot / (Math.sqrt(eNormSq) * aNorm + 1e-9);
  const estAlpha = intSum / Math.max(1, intCount) - outSum / Math.max(1, outCount);

  // Spatial gradient correlation (dE vs dA): needle-sharp peak at exact 0-pixel shift!
  let gDot = 0;
  let gENormSq = 0;
  let gANormSq = 0;
  for (let y = 0; y < S - 1; y++) {
    const row = y * S;
    const rowNext = (y + 1) * S;
    for (let x = 0; x < S - 1; x++) {
      const idx = row + x;
      const dEx = E[idx + 1] - E[idx];
      const dEy = E[rowNext + x] - E[idx];
      const dAx = A[idx + 1] - A[idx];
      const dAy = A[rowNext + x] - A[idx];
      gDot += dEx * dAx + dEy * dAy;
      gENormSq += dEx * dEx + dEy * dEy;
      gANormSq += dAx * dAx + dAy * dAy;
    }
  }
  const gradCorr = gDot / (Math.sqrt(gENormSq * gANormSq) + 1e-9);

  const sortedCorrs = [...frameCorrs].sort((a, b) => a - b);
  const mid = Math.floor(sortedCorrs.length / 2);
  const medianFrameCorr =
    sortedCorrs.length % 2 === 1
      ? sortedCorrs[mid]
      : 0.5 * (sortedCorrs[mid - 1] + sortedCorrs[mid]);
  const positiveFrameRatio =
    frameCorrs.filter((c) => c > 0.35).length / Math.max(1, frameCorrs.length);

  return {
    sampledFrames: nFrames,
    informativeFrames,
    corr: Number(corr.toFixed(4)),
    gradCorr: Number(gradCorr.toFixed(4)),
    estAlpha: Number(estAlpha.toFixed(4)),
    medianFrameCorr: Number(medianFrameCorr.toFixed(4)),
    positiveFrameRatio: Number(positiveFrameRatio.toFixed(3)),
  };
}

function isDetectionValid(score, { calibrated = false } = {}) {
  if (!score) return false;
  const minCorr = calibrated ? DETECT_THRESHOLDS.minCorrCalibrated : DETECT_THRESHOLDS.minCorrAdaptive;
  const detected =
    score.corr >= minCorr &&
    score.estAlpha >= DETECT_THRESHOLDS.minAlpha &&
    score.estAlpha <= DETECT_THRESHOLDS.maxAlpha &&
    score.medianFrameCorr >= DETECT_THRESHOLDS.minMedianFrameCorr &&
    score.positiveFrameRatio >= DETECT_THRESHOLDS.minPositiveFrameRatio;
  if (!detected) return false;
  if (score.rgbSpread !== undefined && score.rgbSpread !== null) {
    if (score.rgbSpread > 0.14 || score.rgbMaxAlpha > 0.58 || score.rgbMinAlpha < 0.08) {
      return false;
    }
  }
  return true;
}

/**
 * Verify that a candidate overlay is a neutral white alpha blend (R≈G≈B implied alpha)
 * rather than a colored badge/logo (e.g. a blue/purple icon on a dark background).
 */
async function measureRgbOverlayNeutrality(filePath, meta, iconX, iconY, iconSize) {
  const pad = roundEven(Math.max(8, Math.round(iconSize * 0.22)));
  const cropX = floorEven(Math.max(0, iconX - pad));
  const cropY = floorEven(Math.max(0, iconY - pad));
  const cropX2 = Math.min(meta.width, ceilEven(iconX + iconSize + pad));
  const cropY2 = Math.min(meta.height, ceilEven(iconY + iconSize + pad));
  const cropW = cropX2 - cropX;
  const cropH = cropY2 - cropY;

  const isImage = Boolean(meta.isImageFormat);
  const maxSamples = isImage ? 1 : 4;
  const vfParts = [];
  if (!isImage) {
    const safeDur = meta.duration && meta.duration > 0.2 ? meta.duration : 6.0;
    const sampleFps = Math.max(0.5, Math.min(4, maxSamples / safeDur));
    vfParts.push(`fps=${sampleFps.toFixed(3)}`);
  }
  vfParts.push(`crop=${cropW}:${cropH}:${cropX}:${cropY}:exact=1`);

  const raw = await runTool(
    FFMPEG_BIN,
    [
      "-threads", "1",
      "-v", "error",
      "-i", filePath,
      "-map", `0:${meta.videoStreamIndex ?? 0}`,
      "-vf", vfParts.join(","),
      "-frames:v", String(maxSamples),
      "-f", "rawvideo",
      "-pix_fmt", "rgb24",
      "-",
    ],
    { binaryStdout: true },
  );

  const frameBytes = cropW * cropH * 3;
  const nFrames = Math.floor(raw.length / frameBytes);
  if (nFrames === 0) return null;

  const ox = iconX - cropX;
  const oy = iconY - cropY;
  const S = iconSize;
  const A = getUnitStarMap(S);
  const marginGap = Math.max(2, Math.round(S * 0.04));

  const sumNum = [0, 0, 0];
  const sumDen = [0, 0, 0];

  for (let f = 0; f < nFrames; f++) {
    const base = f * frameBytes;
    const bgSum = [0, 0, 0];
    let bgCount = 0;
    for (let y = 0; y < cropH; y++) {
      for (let x = 0; x < cropW; x++) {
        if (y < oy - marginGap || y >= oy + S + marginGap || x < ox - marginGap || x >= ox + S + marginGap) {
          const j = base + (y * cropW + x) * 3;
          bgSum[0] += raw[j];
          bgSum[1] += raw[j + 1];
          bgSum[2] += raw[j + 2];
          bgCount++;
        }
      }
    }
    if (bgCount === 0) continue;
    const bg = [bgSum[0] / bgCount, bgSum[1] / bgCount, bgSum[2] / bgCount];

    const intSum = [0, 0, 0];
    let intCount = 0;
    const outSum = [0, 0, 0];
    let outCount = 0;
    for (let y = 0; y < S; y++) {
      const rowBase = base + ((oy + y) * cropW + ox) * 3;
      const aRow = y * S;
      for (let x = 0; x < S; x++) {
        const aVal = A[aRow + x];
        const j = rowBase + x * 3;
        if (aVal > 0.85) {
          intSum[0] += raw[j];
          intSum[1] += raw[j + 1];
          intSum[2] += raw[j + 2];
          intCount++;
        } else if (aVal < 0.02) {
          outSum[0] += raw[j];
          outSum[1] += raw[j + 1];
          outSum[2] += raw[j + 2];
          outCount++;
        }
      }
    }
    if (intCount === 0) continue;

    for (let c = 0; c < 3; c++) {
      const refBg = outCount > 0 ? outSum[c] / outCount : bg[c];
      // Skip near-clipped white channels so clipped sky frames don't dilute RGB alpha
      if (255 - refBg < 18) continue;
      const d = 255 - refBg;
      const r = intSum[c] / intCount - refBg;
      sumNum[c] += r * d;
      sumDen[c] += d * d;
    }
  }

  if (sumDen[0] < 1e-3 || sumDen[1] < 1e-3 || sumDen[2] < 1e-3) return null;
  const chAlpha = [0, 1, 2].map((c) => sumNum[c] / sumDen[c]);
  const rgbMinAlpha = Math.min(...chAlpha);
  const rgbMaxAlpha = Math.max(...chAlpha);
  const rgbSpread = rgbMaxAlpha - rgbMinAlpha;
  return {
    rgbAlpha: chAlpha.map((v) => Number(v.toFixed(4))),
    rgbMinAlpha: Number(rgbMinAlpha.toFixed(4)),
    rgbMaxAlpha: Number(rgbMaxAlpha.toFixed(4)),
    rgbSpread: Number(rgbSpread.toFixed(4)),
  };
}

/**
 * Evaluate an exact (iconX, iconY, iconSize) at full native resolution.
 */
async function evaluateNativeCandidate(filePath, meta, iconX, iconY, iconSize, { useEmpirical48 = false, maxSamples = 24 } = {}) {
  const pad = roundEven(Math.max(8, Math.round(iconSize * 0.22)));
  const cropX = floorEven(Math.max(0, iconX - pad));
  const cropY = floorEven(Math.max(0, iconY - pad));
  const cropX2 = Math.min(meta.width, ceilEven(iconX + iconSize + pad));
  const cropY2 = Math.min(meta.height, ceilEven(iconY + iconSize + pad));
  const cropW = cropX2 - cropX;
  const cropH = cropY2 - cropY;

  const { raw, nFrames } = await sampleGrayFrames(
    filePath,
    meta,
    cropX,
    cropY,
    cropW,
    cropH,
    cropW,
    cropH,
    maxSamples,
  );
  const score = scoreCandidateInBuffer(
    raw,
    nFrames,
    cropW,
    cropH,
    iconX - cropX,
    iconY - cropY,
    iconSize,
    { useEmpirical48 },
  );
  return { score, raw, nFrames, cropX, cropY, cropW, cropH };
}

/**
 * Refine (iconX, iconY, iconSize) around an initial native estimate using one ROI decode
 * and coordinate search to 1-pixel precision.
 */
async function refineNativeCandidate(filePath, meta, initX, initY, initSize, searchRadius = 10, sizeRadius = 8) {
  const pad = roundEven(Math.max(12, Math.round(initSize * 0.22)) + searchRadius + Math.ceil(sizeRadius / 2));
  const cropX = floorEven(Math.max(0, initX - pad));
  const cropY = floorEven(Math.max(0, initY - pad));
  const cropX2 = Math.min(meta.width, ceilEven(initX + initSize + pad));
  const cropY2 = Math.min(meta.height, ceilEven(initY + initSize + pad));
  const cropW = cropX2 - cropX;
  const cropH = cropY2 - cropY;

  const { raw, nFrames } = await sampleGrayFrames(
    filePath,
    meta,
    cropX,
    cropY,
    cropW,
    cropH,
    cropW,
    cropH,
    18,
  );

  // On single-frame images with grain, weight corr higher while still using gradCorr for exact 0px edge lock
  const corrW = nFrames === 1 ? 0.65 : 0.35;
  const gradW = 1.0 - corrW;
  const metricOf = (sc, useGrad) => (sc ? (useGrad ? corrW * sc.corr + gradW * sc.gradCorr : sc.corr) : -1);

  let bestX = initX - cropX;
  let bestY = initY - cropY;
  let bestS = initSize;
  let bestScore = scoreCandidateInBuffer(raw, nFrames, cropW, cropH, bestX, bestY, bestS);
  let bestMetric = metricOf(bestScore, false);

  // Coarse step uses template corr; fine 1px step uses gradient-weighted alignment for exact 0px edge lock
  const coarseStep = Math.max(2, Math.round(searchRadius / 3));
  for (const [step, useGrad] of [
    [coarseStep, false],
    [1, true],
  ]) {
    bestMetric = metricOf(bestScore, useGrad);
    let improved = true;
    let iter = 0;
    while (improved && iter < 10) {
      improved = false;
      iter++;
      // Position search
      for (const [dx, dy] of [
        [-step, 0], [step, 0], [0, -step], [0, step],
        [-step, -step], [step, -step], [-step, step], [step, step],
      ]) {
        const nx = bestX + dx;
        const ny = bestY + dy;
        if (Math.abs(nx - (initX - cropX)) > searchRadius) continue;
        if (Math.abs(ny - (initY - cropY)) > searchRadius) continue;
        const sc = scoreCandidateInBuffer(raw, nFrames, cropW, cropH, nx, ny, bestS);
        const m = metricOf(sc, useGrad);
        if (m > bestMetric + 0.0002) {
          bestMetric = m;
          bestScore = sc;
          bestX = nx;
          bestY = ny;
          improved = true;
        }
      }
      // Size search: +-2*step on coarse pass, +-1 and +-2 on fine pass (allows exact odd icon sizes like 121px)
      const sizeDeltas = step === 1 ? [-2, -1, 1, 2] : [-step * 2, step * 2];
      for (const ds of sizeDeltas) {
        const ns = bestS + ds;
        if (ns < 16 || Math.abs(ns - initSize) > sizeRadius) continue;
        const nx = bestX - Math.round(ds / 2);
        const ny = bestY - Math.round(ds / 2);
        const sc = scoreCandidateInBuffer(raw, nFrames, cropW, cropH, nx, ny, ns);
        const m = metricOf(sc, useGrad);
        if (m > bestMetric + 0.0002) {
          bestMetric = m;
          bestScore = sc;
          bestX = nx;
          bestY = ny;
          bestS = ns;
          improved = true;
        }
      }
    }
  }

  // Final verification on 24 frames (or 1 frame for image) at the locked-in 1-pixel coordinates
  const finalX = cropX + bestX;
  const finalY = cropY + bestY;
  const finalEval = await evaluateNativeCandidate(filePath, meta, finalX, finalY, bestS, { maxSamples: 24 });
  let finalScore = finalEval.score;
  // Run fast RGB white-overlay neutrality check only when grayscale score passes
  if (finalScore && isDetectionValid(finalScore, { calibrated: false })) {
    const rgb = await measureRgbOverlayNeutrality(filePath, meta, finalX, finalY, bestS);
    if (rgb) finalScore = { ...finalScore, ...rgb };
  }
  return {
    iconX: finalX,
    iconY: finalY,
    iconSize: bestS,
    score: finalScore,
  };
}

/**
 * Coarse multi-scale scan across the bottom-right corner on a downsampled grid.
 * Uses summed-area tables (integral images) for O(1) window mean/variance so a full
 * multi-scale scan across a 4K video corner completes in <100ms in pure JS.
 */
async function coarseCornerSearch(filePath, meta) {
  const W = meta.width;
  const H = meta.height;
  const minDim = Math.min(W, H);

  // Search bottom-right corner covering at least 36% of each side (and 45% of minDim)
  const cropW = Math.min(W, Math.round(Math.max(0.36 * W, 0.45 * minDim)));
  const cropH = Math.min(H, Math.round(Math.max(0.36 * H, 0.45 * minDim)));
  const cropX = W - cropW;
  const cropY = H - cropH;

  // Downscale so minDim maps to ~360px (scale=1 for <=480p, ~2 for 720p, ~3 for 1080p, ~6 for 4K)
  const ds = Math.max(1, minDim / 360);
  const outW = Math.max(64, Math.round(cropW / ds));
  const outH = Math.max(64, Math.round(cropH / ds));
  const actualScaleX = cropW / outW;
  const actualScaleY = cropH / outH;

  const { raw, nFrames } = await sampleGrayFrames(
    filePath,
    meta,
    cropX,
    cropY,
    cropW,
    cropH,
    outW,
    outH,
    16,
  );

  // Build temporal mean image of the downscaled corner
  const frameSize = outW * outH;
  const meanImg = new Float32Array(frameSize);
  for (let f = 0; f < nFrames; f++) {
    const base = f * frameSize;
    for (let i = 0; i < frameSize; i++) {
      meanImg[i] += raw[base + i];
    }
  }
  for (let i = 0; i < frameSize; i++) meanImg[i] /= nFrames;

  // Integral images of meanImg and meanImg^2 for fast window mean & variance
  const iw = outW + 1;
  const ih = outH + 1;
  const int1 = new Float64Array(iw * ih);
  const int2 = new Float64Array(iw * ih);
  for (let y = 0; y < outH; y++) {
    let rowSum1 = 0;
    let rowSum2 = 0;
    for (let x = 0; x < outW; x++) {
      const v = meanImg[y * outW + x];
      rowSum1 += v;
      rowSum2 += v * v;
      const idx = (y + 1) * iw + (x + 1);
      int1[idx] = int1[y * iw + (x + 1)] + rowSum1;
      int2[idx] = int2[y * iw + (x + 1)] + rowSum2;
    }
  }

  // Candidate icon sizes in downscaled pixels: corresponds to native 3.5% .. 16% of minDim (min 18px native)
  const minS = Math.max(12, Math.round(Math.max(18, 0.035 * minDim) / ds));
  const maxS = Math.min(Math.floor(Math.min(outW, outH) * 0.65), Math.round(Math.min(384, 0.16 * minDim) / ds));
  const sizes = [];
  for (let s = minS; s <= maxS; s = Math.max(s + 2, Math.round(s * 1.15))) {
    sizes.push(s);
  }
  if (sizes.length === 0 || sizes[sizes.length - 1] < maxS) sizes.push(maxS);

  let best = { ncc: -1, x: 0, y: 0, s: 0 };

  for (const s of sizes) {
    if (s < 10 || s >= outW - 2 || s >= outH - 2) continue;
    const tpl = getUnitStarMap(s);
    const nPix = s * s;
    let tMean = 0;
    for (let i = 0; i < nPix; i++) tMean += tpl[i];
    tMean /= nPix;
    const tz = new Float32Array(nPix);
    let tNormSq = 0;
    for (let i = 0; i < nPix; i++) {
      tz[i] = tpl[i] - tMean;
      tNormSq += tz[i] * tz[i];
    }
    const tNorm = Math.sqrt(tNormSq);
    if (tNorm < 1e-6) continue;

    // Sparse interior sampling for speed on larger coarse templates
    const xyStep = s >= 28 ? 2 : 1;
    const maxY = outH - s - 1;
    const maxX = outW - s - 1;

    for (let y = 1; y <= maxY; y += xyStep) {
      for (let x = 1; x <= maxX; x += xyStep) {
        const x1 = x;
        const y1 = y;
        const x2 = x + s;
        const y2 = y + s;
        const sumI = int1[y2 * iw + x2] - int1[y1 * iw + x2] - int1[y2 * iw + x1] + int1[y1 * iw + x1];
        const sumI2 = int2[y2 * iw + x2] - int2[y1 * iw + x2] - int2[y2 * iw + x1] + int2[y1 * iw + x1];
        const meanI = sumI / nPix;
        const varI = sumI2 - sumI * meanI;
        if (varI < 25 * nPix * 0.02) continue; // Nearly flat patch (no icon)

        let dot = 0;
        for (let ty = 0; ty < s; ty++) {
          const mRow = (y + ty) * outW + x;
          const tRow = ty * s;
          for (let tx = 0; tx < s; tx++) {
            dot += meanImg[mRow + tx] * tz[tRow + tx];
          }
        }
        const ncc = dot / (Math.sqrt(varI) * tNorm + 1e-9);
        if (ncc > best.ncc) {
          best = { ncc, x, y, s };
        }
      }
    }
  }

  if (best.ncc < 0.55) {
    return null;
  }

  // Map coarse detection back to native pixel coordinates
  const nativeS = roundEven(best.s * 0.5 * (actualScaleX + actualScaleY));
  const nativeX = Math.round(cropX + best.x * actualScaleX);
  const nativeY = Math.round(cropY + best.y * actualScaleY);
  return {
    coarseNcc: Number(best.ncc.toFixed(4)),
    iconX: clamp(nativeX, 0, W - nativeS),
    iconY: clamp(nativeY, 0, H - nativeS),
    iconSize: clamp(nativeS, 16, Math.min(W, H) - 8),
    downscaleFactor: Number(ds.toFixed(2)),
  };
}

/**
 * Full multi-resolution localization + verification for any video or still image up to 4K.
 */
async function locateAndDetectWatermark(filePath, meta) {
  const W = meta.width;
  const H = meta.height;
  const minDim = Math.min(W, H);
  const sizeKey = `${W}x${H}`;
  const isImage = Boolean(meta.isImageFormat);

  // Stage 1: Exact calibrated profile fast-path (720x1280 video)
  const calibrated = !isImage ? CALIBRATED_PROFILES[sizeKey] : null;
  if (calibrated) {
    const ev = await evaluateNativeCandidate(
      filePath,
      meta,
      calibrated.iconX,
      calibrated.iconY,
      calibrated.iconSize,
      { useEmpirical48: Boolean(calibrated.useEmpirical48), maxSamples: 8 },
    );
    let calScore = ev.score;
    if (calScore && isDetectionValid(calScore, { calibrated: true })) {
      const rgb = await measureRgbOverlayNeutrality(
        filePath,
        meta,
        calibrated.iconX,
        calibrated.iconY,
        calibrated.iconSize,
      );
      if (rgb) calScore = { ...calScore, ...rgb };
    }
    if (isDetectionValid(calScore, { calibrated: true })) {
      const patch = computePatchGeometry(W, H, calibrated.iconX, calibrated.iconY, calibrated.iconSize, { isImage });
      return {
        matched: true,
        mode: "calibrated-profile",
        profileId: calibrated.id,
        spec: {
          ...calibrated,
          ...patch,
        },
        detection: { detected: true, ...calScore },
      };
    }
    // If calibrated 720x1280 did not match at exact coordinates, still check adaptive corner
    // just in case a 720x1280 clip had a non-standard size/margin, else return the calibrated score.
    const coarse = await coarseCornerSearch(filePath, meta);
    if (!coarse) {
      return {
        matched: false,
        mode: "calibrated-profile",
        profileId: calibrated.id,
        detection: { detected: false, ...(calScore || {}) },
      };
    }
    const refined = await refineNativeCandidate(
      filePath,
      meta,
      coarse.iconX,
      coarse.iconY,
      coarse.iconSize,
      Math.max(8, Math.ceil(coarse.downscaleFactor * 3)),
      Math.max(8, roundEven(coarse.iconSize * 0.2)),
    );
    if (isDetectionValid(refined.score, { calibrated: false })) {
      return buildAdaptiveMatch(W, H, refined, "adaptive-corner-search", coarse.coarseNcc, { isImage });
    }
    return {
      matched: false,
      mode: "calibrated-profile",
      profileId: calibrated.id,
      detection: { detected: false, ...(calScore || {}) },
    };
  }

  // Stage 2: Proportional Google Flow prediction (scaled directly from calibrated 720x1280 ratio)
  const propSize = clamp(Math.round(minDim * (48 / 720)), 16, 384);
  const propMargin = Math.round(minDim * (96 / 720));
  const propX = clamp(W - propMargin - propSize, 0, W - propSize);
  const propY = clamp(H - propMargin - propSize, 0, H - propSize);

  const propEval = await evaluateNativeCandidate(filePath, meta, propX, propY, propSize, { maxSamples: 12 });
  if (propEval.score && propEval.score.corr >= 0.90 && propEval.score.gradCorr >= 0.80 && propEval.score.estAlpha >= DETECT_THRESHOLDS.minAlpha) {
    const rgb = await measureRgbOverlayNeutrality(filePath, meta, propX, propY, propSize);
    const score = rgb ? { ...propEval.score, ...rgb } : propEval.score;
    if (isDetectionValid(score, { calibrated: false })) {
      return buildAdaptiveMatch(W, H, { iconX: propX, iconY: propY, iconSize: propSize, score }, "proportional-fast-path", null, { isImage });
    }
  }
  if (propEval.score && propEval.score.corr >= 0.62 && propEval.score.estAlpha >= 0.10) {
    const refined = await refineNativeCandidate(
      filePath,
      meta,
      propX,
      propY,
      propSize,
      Math.max(6, Math.round(propSize * 0.14)),
      Math.max(6, roundEven(propSize * 0.16)),
    );
    if (isDetectionValid(refined.score, { calibrated: false })) {
      return buildAdaptiveMatch(W, H, refined, "proportional-refined", null, { isImage });
    }
  }

  // Stage 3: Adaptive multi-scale bottom-right corner search (handles arbitrary margins/scales up to 4K)
  const coarse = await coarseCornerSearch(filePath, meta);
  if (coarse) {
    const searchRad = Math.max(8, Math.ceil(coarse.downscaleFactor * 3));
    const sizeRad = Math.max(8, roundEven(coarse.iconSize * 0.22));
    const refined = await refineNativeCandidate(
      filePath,
      meta,
      coarse.iconX,
      coarse.iconY,
      coarse.iconSize,
      searchRad,
      sizeRad,
    );
    if (isDetectionValid(refined.score, { calibrated: false })) {
      return buildAdaptiveMatch(W, H, refined, "adaptive-corner-search", coarse.coarseNcc, { isImage });
    }
    return {
      matched: false,
      mode: "adaptive-corner-search",
      profileId: `google-flow-adaptive-${W}x${H}`,
      detection: {
        detected: false,
        coarseNcc: coarse.coarseNcc,
        ...(refined.score || {}),
      },
    };
  }

  return {
    matched: false,
    mode: "proportional-and-corner-search",
    profileId: `google-flow-adaptive-${W}x${H}`,
    detection: {
      detected: false,
      ...(propEval.score || {}),
    },
  };
}

function buildAdaptiveMatch(mediaW, mediaH, refined, mode, coarseNcc, { isImage = false } = {}) {
  const { iconX, iconY, iconSize, score } = refined;
  const patch = computePatchGeometry(mediaW, mediaH, iconX, iconY, iconSize, { isImage });
  // Use calibrated 0.301 (or 0.296 for lossless RGB images) when measured opacity is right near 30%, otherwise adapt smoothly
  const defaultPeak = isImage ? 0.296 : DEFAULT_PEAK_ALPHA;
  const peakAlpha =
    Math.abs(score.estAlpha - defaultPeak) <= 0.035
      ? defaultPeak
      : clamp(score.estAlpha, 0.16, 0.48);
  const edgeBlurSigma = isImage ? 0 : Number(clamp(1.8 + 0.4 * (iconSize / 48), 1.6, 2.8).toFixed(2));
  const orientation = mediaW === mediaH ? "square" : mediaW > mediaH ? "landscape" : "portrait";
  const kindTag = isImage ? "image" : "video";

  return {
    matched: true,
    mode,
    profileId: `google-flow-adaptive-${kindTag}-${mediaW}x${mediaH}-${orientation}`,
    spec: {
      id: `google-flow-adaptive-${kindTag}-${mediaW}x${mediaH}-${orientation}`,
      width: mediaW,
      height: mediaH,
      iconX,
      iconY,
      iconSize,
      useEmpirical48: false,
      peakAlpha: Number(peakAlpha.toFixed(4)),
      edgeBlurSigma,
      ...patch,
    },
    detection: {
      detected: true,
      ...(coarseNcc !== null ? { coarseNcc } : {}),
      ...score,
    },
  };
}

function buildColorOutputArgs(meta) {
  const args = [];
  const valid = (v) => v && v !== "unknown" && v !== "reserved";
  if (valid(meta.colorSpace)) args.push("-colorspace", meta.colorSpace);
  if (valid(meta.colorTransfer)) args.push("-color_trc", meta.colorTransfer);
  if (valid(meta.colorPrimaries)) args.push("-color_primaries", meta.colorPrimaries);
  if (valid(meta.colorRange)) args.push("-color_range", meta.colorRange);
  return args;
}

function shouldTranscodeAudioToAac(meta, outputExt) {
  if (!meta.audioCount) return false;
  if (!MP4_CONTAINERS.has(outputExt.toLowerCase())) return false;
  return (meta.audioCodecs || []).some((codec) => !MP4_SAFE_AUDIO_CODECS.has(codec));
}

async function removeWatermarkVideo(inputPath, tempOutputPath, meta, spec, maskDir) {
  const { alphaBuf, ringBuf } = buildRepairMaskBuffers(spec);
  const alphaPath = join(maskDir, "alpha.yuv");
  const ringPath = join(maskDir, "ring.yuv");
  writeFileSync(alphaPath, alphaBuf);
  writeFileSync(ringPath, ringBuf);

  const PW = spec.patchW;
  const PH = spec.patchH;
  const PX = spec.patchX;
  const PY = spec.patchY;

  const isFullRange = meta.colorRange === "pc" || meta.pixFmt === "yuvj420p";
  const yWhite = isFullRange ? 255 : 235;
  const yMin = isFullRange ? 0 : 16;
  const yMax = isFullRange ? 255 : 235;
  const uvMin = isFullRange ? 0 : 16;
  const uvMax = isFullRange ? 255 : 240;

  const lutY = `clip((x-(y/${ALPHA_SCALE})*${yWhite})/(1-y/${ALPHA_SCALE}),${yMin},${yMax})`;
  const lutUV = `clip((x-(y/${ALPHA_SCALE})*128)/(1-y/${ALPHA_SCALE}),${uvMin},${uvMax})`;
  const vIn = `0:${meta.videoStreamIndex ?? 0}`;

  const filterComplex = [
    `[${vIn}]format=yuv420p,split=2[bg][src]`,
    `[src]crop=${PW}:${PH}:${PX}:${PY}:exact=1[roi]`,
    `[roi][1:v]lut2=c0='${lutY}':c1='${lutUV}':c2='${lutUV}':eof_action=repeat,split=2[inv_a][inv_b]`,
    `[inv_b]median=radius=2,gblur=sigma=2.8[sm]`,
    `[inv_a][sm][2:v]maskedmerge[fixed]`,
    `[bg][fixed]overlay=${PX}:${PY}:shortest=1[vout]`,
  ].join(";");

  const outExt = extname(tempOutputPath).toLowerCase();
  const transcodeAudio = shouldTranscodeAudioToAac(meta, outExt);
  const audioArgs = transcodeAudio ? ["-c:a", "aac", "-b:a", "192k"] : ["-c:a", "copy"];

  const ffmpegArgs = [
    "-y",
    "-v", "error",
    "-threads", FFMPEG_THREADS,
    "-filter_threads", "1",
    "-filter_complex_threads", "1",
    "-i", inputPath,
    "-f", "rawvideo", "-pix_fmt", "yuv420p", "-s", `${PW}x${PH}`, "-i", alphaPath,
    "-stream_loop", "-1", "-f", "rawvideo", "-pix_fmt", "yuv420p", "-s", `${PW}x${PH}`, "-i", ringPath,
    "-filter_complex", filterComplex,
    "-map", "[vout]",
    "-map", "0:a?",
    "-fps_mode", "passthrough",
    "-c:v", "libx264",
    "-crf", "17",
    "-preset", FFMPEG_X264_PRESET,
    "-x264-params", "rc-lookahead=10:ref=1:bframes=2",
    "-pix_fmt", "yuv420p",
    ...buildColorOutputArgs(meta),
    ...audioArgs,
    ...(MP4_CONTAINERS.has(outExt) ? ["-movflags", "+faststart"] : []),
    tempOutputPath,
  ];

  await runTool(FFMPEG_BIN, ffmpegArgs);
  return { audioTranscodedToAac: transcodeAudio };
}

/**
 * Remove the Gemini icon from a still image in native RGB24 (preserving original alpha
 * channel on transparent PNG/WebP outputs) using exact inverse alpha compositing + a tight
 * 2px perimeter median pass that removes edge residual without blurring image grain.
 */
async function removeWatermarkImage(inputPath, tempOutputPath, meta, spec, maskDir) {
  const { alphaBuf, ringBuf } = buildImageRepairMaskBuffers(spec);
  const alphaPath = join(maskDir, "alpha.rgb");
  const ringPath = join(maskDir, "ring.rgb");
  writeFileSync(alphaPath, alphaBuf);
  writeFileSync(ringPath, ringBuf);

  const PW = spec.patchW;
  const PH = spec.patchH;
  const PX = spec.patchX;
  const PY = spec.patchY;

  const lutRgb = `clip((x-(y/${ALPHA_SCALE})*255)/(1-y/${ALPHA_SCALE}),0,255)`;
  const ext = extname(tempOutputPath).toLowerCase();
  const hasAlphaInput = Boolean(meta.pixFmt && ALPHA_PIX_FMT_RE.test(meta.pixFmt));
  const preserveAlpha = hasAlphaInput && (ext === ".png" || ext === ".webp" || ext === ".tif" || ext === ".tiff");
  const vIn = `0:${meta.videoStreamIndex ?? 0}`;

  const filterSteps = preserveAlpha
    ? [
        `[${vIn}]split=2[orig_for_alpha][orig_for_rgb]`,
        `[orig_for_alpha]format=rgba,alphaextract[orig_a]`,
        `[orig_for_rgb]format=rgb24,split=2[bg][src]`,
        `[src]crop=${PW}:${PH}:${PX}:${PY}:exact=1[roi]`,
        `[roi][1:v]lut2=c0='${lutRgb}':c1='${lutRgb}':c2='${lutRgb}':eof_action=repeat,split=2[inv_a][inv_b]`,
        `[inv_b]median=radius=1[sm]`,
        `[inv_a][sm][2:v]maskedmerge[fixed]`,
        `[bg][fixed]overlay=${PX}:${PY}:format=rgb:shortest=1[rgb_out]`,
        `[rgb_out][orig_a]alphamerge[vout]`,
      ]
    : [
        `[${vIn}]format=rgb24,split=2[bg][src]`,
        `[src]crop=${PW}:${PH}:${PX}:${PY}:exact=1[roi]`,
        `[roi][1:v]lut2=c0='${lutRgb}':c1='${lutRgb}':c2='${lutRgb}':eof_action=repeat,split=2[inv_a][inv_b]`,
        `[inv_b]median=radius=1[sm]`,
        `[inv_a][sm][2:v]maskedmerge[fixed]`,
        `[bg][fixed]overlay=${PX}:${PY}:format=rgb:shortest=1[vout]`,
      ];

  const encArgs = [];
  if (ext === ".jpg" || ext === ".jpeg") {
    encArgs.push("-q:v", "2");
  } else if (ext === ".webp") {
    encArgs.push("-quality", "95");
  } else if (ext === ".png") {
    encArgs.push("-compression_level", "6");
  }

  const ffmpegArgs = [
    "-y",
    "-v", "error",
    "-threads", FFMPEG_THREADS,
    "-filter_threads", "1",
    "-filter_complex_threads", "1",
    "-i", inputPath,
    "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", `${PW}x${PH}`, "-i", alphaPath,
    "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", `${PW}x${PH}`, "-i", ringPath,
    "-filter_complex", filterSteps.join(";"),
    "-map", "[vout]",
    "-frames:v", "1",
    "-update", "1",
    ...encArgs,
    tempOutputPath,
  ];

  await runTool(FFMPEG_BIN, ffmpegArgs);
}

async function verifyOutput(tempOutputPath, inputMeta, spec, { audioTranscodedToAac = false } = {}) {
  if (!existsSync(tempOutputPath)) {
    throw new Error("Encoded output file was not created.");
  }
  const stat = statSync(tempOutputPath);
  if (stat.size <= 0) {
    throw new Error("Encoded output file is empty.");
  }

  const outMeta = await probeMedia(tempOutputPath);

  if (outMeta.width !== inputMeta.width || outMeta.height !== inputMeta.height) {
    throw new Error(
      `Output dimensions ${outMeta.width}x${outMeta.height} do not match input ${inputMeta.width}x${inputMeta.height}.`,
    );
  }

  if (!inputMeta.isImageFormat) {
    if (inputMeta.nbFrames !== null && outMeta.nbFrames !== null && outMeta.nbFrames !== inputMeta.nbFrames) {
      throw new Error(
        `Output frame count (${outMeta.nbFrames}) does not match input (${inputMeta.nbFrames}).`,
      );
    }

    if (
      inputMeta.duration !== null &&
      outMeta.duration !== null &&
      Math.abs(outMeta.duration - inputMeta.duration) > 0.15
    ) {
      throw new Error(
        `Output duration (${outMeta.duration.toFixed(3)}s) drifted from input (${inputMeta.duration.toFixed(3)}s).`,
      );
    }

    if (inputMeta.audioCount > 0) {
      if (outMeta.audioCount !== inputMeta.audioCount) {
        throw new Error(
          `Output audio stream count (${outMeta.audioCount}) does not match input (${inputMeta.audioCount}).`,
        );
      }
      if (inputMeta.audio && outMeta.audio) {
        const expectedCodec = audioTranscodedToAac ? "aac" : inputMeta.audio.codecName;
        if (
          outMeta.audio.codecName !== expectedCodec ||
          outMeta.audio.sampleRate !== inputMeta.audio.sampleRate ||
          outMeta.audio.channels !== inputMeta.audio.channels
        ) {
          throw new Error("Output audio stream properties do not match input.");
        }
      }
    }
  }

  const postEval = await evaluateNativeCandidate(
    tempOutputPath,
    outMeta,
    spec.iconX,
    spec.iconY,
    spec.iconSize,
    { useEmpirical48: Boolean(spec.useEmpirical48), maxSamples: 8 },
  );
  const postScore = postEval.score;
  const stillVisible =
    postScore &&
    postScore.estAlpha >= VERIFY_REMOVED_THRESHOLDS.maxResidualAlpha &&
    postScore.corr >= VERIFY_REMOVED_THRESHOLDS.maxResidualCorr;
  if (stillVisible) {
    throw new Error(
      `Post-removal verification failed: watermark signature still present (corr=${postScore.corr}, estAlpha=${postScore.estAlpha}).`,
    );
  }

  return {
    fileSizeBytes: stat.size,
    meta: outMeta,
    postCheck: { detected: false, ...(postScore || {}) },
  };
}

function publishTempFile(tempPath, finalPath) {
  try {
    renameSync(tempPath, finalPath);
  } catch (err) {
    if (err && err.code === "EXDEV") {
      copyFileSync(tempPath, finalPath);
      unlinkSync(tempPath);
    } else {
      throw err;
    }
  }
}

async function main() {
  const rawArgv = process.argv.slice(2);
  let opts;
  try {
    opts = parseArgs(rawArgv);
  } catch (err) {
    return emitResult(
      { json: rawArgv.includes("--json") },
      { status: "error", message: err.message },
      EXIT_ERROR,
    );
  }

  if (opts.help) {
    printHelp();
    process.exit(EXIT_OK);
  }

  if (!opts.input || (!opts.checkOnly && !opts.output)) {
    return emitResult(
      opts,
      {
        status: "error",
        message: "Missing required arguments. Usage: remove-google-flow-watermark.mjs <inputMedia> <outputMedia> [--overwrite] [--check-only] [--json]",
      },
      EXIT_ERROR,
    );
  }

  const inputPath = resolve(opts.input);
  const outputPath = opts.output ? resolve(opts.output) : null;
  emitStep(opts, "inspect", "Reading media metadata");

  if (!existsSync(inputPath)) {
    return emitResult(
      opts,
      { status: "error", message: `Input file does not exist: ${inputPath}` },
      EXIT_ERROR,
    );
  }

  if (outputPath) {
    if (inputPath.toLowerCase() === outputPath.toLowerCase()) {
      return emitResult(
        opts,
        {
          status: "error",
          message: "Output path must be different from input path so the original file stays intact.",
        },
        EXIT_ERROR,
      );
    }
    if (existsSync(outputPath) && !opts.overwrite) {
      return emitResult(
        opts,
        {
          status: "error",
          message: `Output file already exists: ${outputPath} (pass --overwrite to replace it).`,
        },
        EXIT_ERROR,
      );
    }
  }

  let inputMeta;
  try {
    inputMeta = await probeMedia(inputPath);
  } catch (err) {
    return emitResult(
      opts,
      { status: "error", message: `Failed to inspect input media: ${err.message}` },
      EXIT_ERROR,
    );
  }

  const mediaType = inputMeta.isImageFormat ? "image" : "video";

  if (inputMeta.rotation !== 0) {
    return emitResult(
      opts,
      {
        status: "skipped",
        reason: "unsupported-rotation",
        message: `Skipped: input ${mediaType} has display rotation ${inputMeta.rotation}deg; only unrotated files are supported.`,
        details: {
          input: inputPath,
          mediaType,
          codedDimensions: `${inputMeta.width}x${inputMeta.height}`,
          rotation: inputMeta.rotation,
        },
      },
      EXIT_NO_MATCH,
    );
  }

  if (!inputMeta.isImageFormat && inputMeta.colorTransfer && HDR_TRANSFERS.has(inputMeta.colorTransfer.toLowerCase())) {
    return emitResult(
      opts,
      {
        status: "skipped",
        reason: "unsupported-hdr-transfer",
        message: `Skipped: HDR transfer (${inputMeta.colorTransfer}) is not supported by the 8-bit SDR inverse-alpha pipeline.`,
        details: {
          input: inputPath,
          mediaType,
          dimensions: `${inputMeta.width}x${inputMeta.height}`,
          colorTransfer: inputMeta.colorTransfer,
        },
      },
      EXIT_NO_MATCH,
    );
  }

  const minSide = Math.min(inputMeta.width, inputMeta.height);
  const maxSide = Math.max(inputMeta.width, inputMeta.height);
  const oddVideoDims = !inputMeta.isImageFormat && (inputMeta.width % 2 !== 0 || inputMeta.height % 2 !== 0);
  if (
    !Number.isFinite(minSide) ||
    !Number.isFinite(maxSide) ||
    minSide < MIN_VIDEO_DIM ||
    maxSide > MAX_VIDEO_DIM ||
    oddVideoDims
  ) {
    return emitResult(
      opts,
      {
        status: "skipped",
        reason: "unsupported-geometry",
        message: oddVideoDims
          ? `Skipped: video resolution ${inputMeta.width}x${inputMeta.height} has odd dimensions unsupported by yuv420p H.264.`
          : `Skipped: resolution ${inputMeta.width}x${inputMeta.height} is outside supported bounds (min side >= ${MIN_VIDEO_DIM}px, max side <= ${MAX_VIDEO_DIM}px / 4K).`,
        details: {
          input: inputPath,
          mediaType,
          dimensions: `${inputMeta.width}x${inputMeta.height}`,
          minSideSupported: MIN_VIDEO_DIM,
          maxSideSupported: MAX_VIDEO_DIM,
        },
      },
      EXIT_NO_MATCH,
    );
  }

  let located;
  emitStep(opts, "detect", "Looking for the Gemini icon in the bottom-right corner");
  try {
    located = await locateAndDetectWatermark(inputPath, inputMeta);
  } catch (err) {
    return emitResult(
      opts,
      { status: "error", message: `Failed during watermark detection: ${err.message}` },
      EXIT_ERROR,
    );
  }

  if (!located.matched) {
    return emitResult(
      opts,
      {
        status: "skipped",
        reason: "watermark-not-detected",
        message: `Skipped: expected Google Flow Gemini icon was not detected in bottom-right corner of ${basename(inputPath)} (${inputMeta.width}x${inputMeta.height}).`,
        details: {
          input: inputPath,
          mediaType,
          dimensions: `${inputMeta.width}x${inputMeta.height}`,
          detectionMode: located.mode,
          detection: located.detection,
        },
      },
      EXIT_NO_MATCH,
    );
  }

  const spec = located.spec;

  if (opts.checkOnly) {
    return emitResult(
      opts,
      {
        status: "matched",
        message: `Matched Google Flow Gemini icon (${located.profileId}, ${located.mode}) in ${basename(inputPath)}.`,
        details: {
          input: inputPath,
          mediaType,
          dimensions: `${inputMeta.width}x${inputMeta.height}`,
          profile: located.profileId,
          detectionMode: located.mode,
          iconBounds: {
            x: spec.iconX,
            y: spec.iconY,
            width: spec.iconSize,
            height: spec.iconSize,
          },
          peakAlphaUsed: spec.peakAlpha,
          detection: located.detection,
        },
      },
      EXIT_OK,
    );
  }

  const outDir = dirname(outputPath);
  mkdirSync(outDir, { recursive: true });
  const maskDir = mkdtempSync(join(tmpdir(), "gflow-wm-"));
  const defaultExt = inputMeta.isImageFormat ? (extname(inputPath) || ".png") : ".mp4";
  const outExt = extname(outputPath) || defaultExt;
  const tempOutputPath = join(
    outDir,
    `.tmp-gflow-${process.pid}-${randomBytes(6).toString("hex")}${outExt}`,
  );
  cleanupPaths.add(maskDir);
  cleanupPaths.add(tempOutputPath);

  try {
    emitStep(opts, "render", "Removing the detected icon with FFmpeg");
    let audioTranscodedToAac = false;
    if (inputMeta.isImageFormat) {
      await removeWatermarkImage(inputPath, tempOutputPath, inputMeta, spec, maskDir);
    } else {
      const renderRes = await removeWatermarkVideo(inputPath, tempOutputPath, inputMeta, spec, maskDir);
      audioTranscodedToAac = renderRes.audioTranscodedToAac;
    }
    emitStep(opts, "verify", `Checking the output ${mediaType} and watermark area`);
    const verified = await verifyOutput(tempOutputPath, inputMeta, spec, { audioTranscodedToAac });
    emitStep(opts, "publish", "Saving the verified output");
    publishTempFile(tempOutputPath, outputPath);
    cleanupPaths.delete(tempOutputPath);

    emitResult(
      opts,
      {
        status: "cleaned",
        message: `Removed Google Flow Gemini icon and verified output: ${outputPath}`,
        details: {
          input: inputPath,
          output: outputPath,
          mediaType,
          profile: located.profileId,
          detectionMode: located.mode,
          iconBounds: {
            x: spec.iconX,
            y: spec.iconY,
            width: spec.iconSize,
            height: spec.iconSize,
          },
          repairPatch: {
            x: spec.patchX,
            y: spec.patchY,
            width: spec.patchW,
            height: spec.patchH,
          },
          peakAlphaUsed: spec.peakAlpha,
          edgeBlurSigma: spec.edgeBlurSigma,
          detectionBefore: located.detection,
          detectionAfter: verified.postCheck,
          outputMedia: inputMeta.isImageFormat
            ? {
                dimensions: `${verified.meta.width}x${verified.meta.height}`,
                codec: verified.meta.codecName,
                pixFmt: verified.meta.pixFmt,
                sizeBytes: verified.fileSizeBytes,
              }
            : {
                dimensions: `${verified.meta.width}x${verified.meta.height}`,
                codec: verified.meta.codecName,
                pixFmt: verified.meta.pixFmt,
                frameRate: verified.meta.avgFrameRate,
                frames: verified.meta.nbFrames,
                durationSeconds: verified.meta.duration,
                audio: verified.meta.audio,
                audioTranscodedToAac,
                sizeBytes: verified.fileSizeBytes,
              },
        },
      },
      EXIT_OK,
    );
  } catch (err) {
    emitResult(
      opts,
      {
        status: "error",
        message: `Failed to remove watermark or verify output: ${err.message}`,
        details: { input: inputPath, output: outputPath },
      },
      EXIT_ERROR,
    );
  } finally {
    cleanupTrackedPaths();
  }
}

main().catch((err) => {
  cleanupTrackedPaths();
  console.error(err instanceof Error ? err.message : String(err));
  process.exitCode = EXIT_ERROR;
});
