# Local watermark removal

Watermark removal runs on the local Node server (`server/src/modules/watermark/`). On Cloudflare (`CF_BUILD=1`), the tab is hidden or shows the local-server requirement.

## Two modes on the Watermark tab

1. **General (Antigravity + Python):**
   * Uses Antigravity CLI, FFmpeg/FFprobe, Python 3.12+, and `server/src/modules/watermark/requirements.txt`.
   * Each attempt opens a fresh Antigravity conversation so the agent can inspect, repair, and verify the media.
   * On success, the app saves the output and cleans up the temporary conversation (or isolated API-key profile). Failed/stopped attempts keep context for inspection.
   * Set `FEATURE_WATERMARK_GENERAL_TAB=false` in `.env` to hide General and disable its routes while keeping Custom enabled.
   * Auth: sign in with Google OAuth in the UI, or set `ANTIGRAVITY_API_KEY` in `.env`.

2. **Custom (versioned static scripts):**
   * Select a **Watermark type** and **Version**. Custom defaults to the latest version for that type. Select an older version if it works better for your media.
   * The Google Flow Gemini script uses Node.js, `ffmpeg`, and `ffprobe` locally.
   * Removes the stationary bottom-right Gemini sparkle icon from Google Flow videos (`.mp4`, `.mov`, `.webm`, `.mkv`) and still images (`.png`, `.jpg`, `.webp`, `.bmp`, `.tif`) from `240px` up to `4K` (`4096px`).

When you choose AI repair after General matches a static script, **Update version** saves the verified result as a new script in that type's folder under `server/src/modules/watermark/scripts/`. Earlier versions remain available in Custom.

## How the Custom Google Flow flow works

1. **Locate icon (3-stage fallback):**
   * Fast-path for calibrated `720x1280` portrait videos (`48x48` icon, `96px` bottom-right margins).
   * Proportional layout prediction (`size ≈ round(min(W,H) * 48/720)`) with 1-pixel gradient-locked refinement.
   * Multi-scale bottom-right corner search fallback (normalized cross-correlation, `corr >= 0.78`, `0.14 <= alpha <= 0.50`).
   * Skips cleanly (exit code `2`) if rotated, HDR, out of range, or no icon is detected.
2. **Reverse alpha blend & feather:**
   * **Videos (`yuv420p`):** reverses the white linear alpha overlay via `lut2`, applies a tight `2–3px` perimeter `gblur` (`maskedmerge`) to remove H.264 boundary ringing, and copies audio (`-c:a copy`, or transcodes incompatible audio to `aac`).
   * **Images (`rgb24` / `rgba`):** reverses the overlay in `rgb24`, smooths a `2px` perimeter ring with `median=radius=1`, and preserves alpha on transparent outputs.
3. **Verify & publish:**
   * Re-probes dimensions/duration/audio and re-runs the detector on the repaired region to confirm the icon is gone, then atomically writes `<outputMedia>`.

## Setup & CLI usage

```cmd
REM Setup and readiness check (inside server/)
cd server
npm run watermark:setup
npm run watermark:check

REM Standalone CLI usage (from repo root)
node server\src\modules\watermark\scripts\01-gemini\v2.mjs "input.mp4" "output_clean.mp4"
node server\src\modules\watermark\scripts\01-gemini\v1.mjs "input.png" "output_clean.png" --overwrite --json --progress
```

Exit codes: `0` = cleaned/matched, `2` = skipped (no icon or unsupported geometry/HDR/rotation), `1` = error.
