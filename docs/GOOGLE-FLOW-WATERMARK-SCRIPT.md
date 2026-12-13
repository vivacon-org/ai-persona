# Google Flow Gemini Watermark Removal Script

Standalone local CLI script for removing the stationary bottom-right Gemini sparkle icon from Google Flow **videos and still images** across **all resolutions and orientations up to 4K** (`min(width, height) >= 240`, `max(width, height) <= 4096`) without invoking Antigravity or an AI model.

- **Script:** `web/scripts/remove-google-flow-watermark.mjs`
- **Dependencies:** Node.js (built-in modules only) + `ffmpeg` and `ffprobe` on `PATH` (or via `FFMPEG_PATH` / `FFPROBE_PATH`)
- **Scope:** Kept separate from the general Antigravity watermark workflow (`web/src/watermark/`) so it can be called directly from `cmd`/PowerShell/bash or wired into the web app as a dedicated Google Flow mode.

## Command Usage

Windows Command Prompt (`cmd.exe`):

```cmd
REM Video
node web\scripts\remove-google-flow-watermark.mjs "input.mp4" "output_clean.mp4"

REM Image (PNG, JPG, WebP, BMP, TIFF)
node web\scripts\remove-google-flow-watermark.mjs "input.png" "output_clean.png"
```

PowerShell / bash:

```bash
node web/scripts/remove-google-flow-watermark.mjs <inputMedia> <outputMedia> [options]
```

Options:

| Flag | Description |
| --- | --- |
| `-i, --input <path>` | Input video or image path (alternative to positional argument 1) |
| `-o, --output <path>` | Output video or image path (alternative to positional argument 2; must differ from input) |
| `-f, --overwrite` | Overwrite `<outputMedia>` if it already exists |
| `--check-only` | Validate geometry and detect the icon without writing output |
| `--json` | Emit a structured JSON object on `stdout` |
| `--progress` | Emit structured step progress events on `stderr` |
| `-h, --help` | Print CLI usage |

### Exit Codes

| Code | Status | Meaning |
| --- | --- | --- |
| `0` | `cleaned` / `matched` | Icon matched; media cleaned, verified, and atomically published (or matched under `--check-only`) |
| `2` | `skipped` | Input had display/EXIF rotation (`unsupported-rotation`), HDR PQ/HLG transfer (`unsupported-hdr-transfer`), odd video dimensions or resolution outside `240px..4096px` (`unsupported-geometry`), or did not contain the expected white Gemini icon in the bottom-right corner (`watermark-not-detected`). No output file is written. |
| `1` | `error` | Invalid arguments, missing input/tools, FFmpeg failure, or post-encode verification failure. Original input stays intact and no partial output is published. |

## Supported Media & Resolutions (Up to 4K)

- **Videos:** `.mp4`, `.mov`, `.webm`, `.mkv`, etc. (preserving exact dimensions, frame count, timing, color metadata, and bit-exact audio via `-c:a copy`).
- **Still images:** `.png`, `.jpg`, `.jpeg`, `.webp`, `.bmp`, `.tif`, `.tiff` (processed in native `rgb24` with zero chroma subsampling; preserves original alpha channel on transparent PNG/WebP/TIFF outputs; supports odd image dimensions like `1817x2272`).
- **Resolution range:** All unrotated orientations (portrait, landscape, square) from **`240px` min side** up to **4K (`4096px` max side)** — including `480p`, `720p`, `1080p`, `1440p`, `1817x2272`, UHD 4K (`3840x2160` / `2160x3840`), and DCI 4K (`4096x2160` / `2160x4096`).

### 3-Stage Localization & Calibration

1. **Exact calibrated fast-path (`720x1280` portrait video):**
   - Calibrated directly from 4 original `720x1280` Google Flow videos (`48x48` icon at `x=576, y=1136`, `96px` right/bottom margins, `30.0%` white linear alpha overlay).
2. **Proportional prediction + gradient-locked 1-pixel refinement (videos & images up to 4K):**
   - Both Google Flow videos and Google Flow images follow the exact same proportional layout (`size ≈ round(min(W,H) * 48/720)`, `margin ≈ round(min(W,H) * 96/720)` — e.g. `121px` at `x=1454, y=1909` on `1817x2272` images, `72px` at `1080p`, `144px` at `4K`).
   - Refines `(x, y, size)` to exact 1-pixel precision (including odd icon sizes like `121px`).
3. **Adaptive multi-scale bottom-right corner search (fallback for non-standard margins or icon sizes):**
   - Scans the bottom-right corner (`>=36%` of each dimension) on a downsampled grid using integral-image multi-scale NCC across icon sizes `3.5%–16%` of `min(W,H)` (up to `384px`), then refines to native 1-pixel precision and enforces strict verification (`corr >= 0.78`, `0.14 <= estAlpha <= 0.50`).

## How Removal & Verification Work

- **Video repair (`yuv420p`):** Crops an even-aligned padded patch, reverses the linear white alpha blend in native `yuv420p` via `lut2` (TV-range `16..235` or full-range `0..255`), applies a narrow `gblur` (`sigma = 1.6..2.8`) strictly along a `2–3px` feathered perimeter ring (`maskedmerge`) to remove H.264 DCT boundary ringing, overlays back onto the primary video stream (ignoring embedded cover art), copies container-safe audio (`-c:a copy`, or automatically transcodes incompatible codecs like PCM/Vorbis to `aac` for `.mp4`), and encodes H.264 (`libx264 -crf 17 -preset medium -movflags +faststart`).
- **Still image repair (`rgb24` / `rgba`):** Crops the padded patch in native `rgb24`, reverses the linear white alpha blend via `lut2`, applies `median=radius=1` strictly along a tight `2px` perimeter ring (`maskedmerge`) to erase residual contour lines without blurring fine photographic grain, overlays back onto the image (`format=rgb`), and re-attaches the original alpha plane (`alphamerge`) for transparent PNG/WebP/TIFF inputs.
- **Verification & atomic publish:** Probes the temp output to verify exact dimensions (plus frame count, duration, and audio for videos), re-runs the native-resolution detector at the repaired coordinates to confirm the icon signature is gone, and atomically renames the verified file to `<outputMedia>`.
