# Antigravity task

Build a reusable local script that removes the small Gemini icon from the bottom-right corner of my Google Flow videos. In my target clips, the icon is stationary and uses the same design and size. The script should handle this specific icon so we can run the same checked-in code on future clips without calling Antigravity or another model. The examples are for calibration and testing.

## Calibrate from my examples

- Inspect the original watermarked Google Flow files under `web-data/watermark/uploads/`. Start with `Woman_walking_past_Vespa_in_12cd1ef0.mp4` if it has the icon. Use any other original clips or still images that visibly have the same icon. Files named `*_clean.mp4` are previous repairs and may be used for comparison.
- Measure the icon's bounds and transparent edges across several frames and backgrounds. Check which resolutions and orientations actually share a mask or need different coordinates. Document the supported sizes from the footage. If the examples only establish one size, support that size first.
- Compare repairs on light, dark, and moving backgrounds. Use the smallest mask that covers the icon, including its edges. Test whether reversing the alpha blend works when the overlay parameters can be estimated reliably. Otherwise use a small local repair with blended edges.

## Deliver the script

- Create one stable script under `web/scripts/` that takes an input video and an output path. Use the existing FFmpeg and FFprobe tools and as little additional code or dependency setup as practical. Use still images for calibration if useful. The required output is video.
- Check that the input matches a supported geometry and contains the expected icon at the measured position. Skip or return a clear message for clips without a match. Keep the original intact and fail clearly if the script cannot produce a valid result.
- Keep the repair inside the mask, preserve the original dimensions and timing, and keep the audio. Verify the new video before publishing it to the requested output path.
- Demonstrate the script on at least one original watermarked clip and one clip without the icon. Check frames visually and report the command, output path, media properties, and any visible artifacts. If only one suitable watermarked clip is available, say which parts still need to be validated on additional clips.
- Keep the script separate from the general Antigravity watermark workflow for this task. Document its command and supported inputs so the web app can call it later as a dedicated Google Flow mode.
