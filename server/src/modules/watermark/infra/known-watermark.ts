import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { extname, join } from "node:path";
import { classifyWatermarkMedia } from "@/modules/watermark/domain/service";
import { safeRm, whichBin } from "./bin";
import { classifyWatermarkWithScripts, runCustomWatermarkScript } from "./custom-runner-node";
import type { WatermarkClassificationMatch } from "./model/watermark-classification-match";

/** Shorter than the lease of an Autopilot step. */
const TIMEOUT_MS: number = 10 * 60_000;

/**
 * Finds a mark one of the saved scripts knows and takes it off, on this computer and without AI. Null when none is found.
 * It works beside the list of the Watermark tab, so it neither waits for a batch nor stops one.
 */
export async function cleanKnownWatermark(
  name: string,
  bytes: Uint8Array,
  repoRoot?: string,
): Promise<{ bytes: Uint8Array; mime: string } | null> {
  const media: ReturnType<typeof classifyWatermarkMedia> = classifyWatermarkMedia(name);
  if (!media) throw new Error("Not a picture or video the watermark scripts can read.");
  // Without them every script says "no match", which would look like a clean picture.
  if (!whichBin("ffmpeg") || !whichBin("ffprobe")) throw new Error("FFmpeg was not found.");
  const workDir: string = mkdtempSync(join(tmpdir(), "aip-wm-known-"));
  const inputPath: string = join(workDir, "input" + media.ext);
  const outputPath: string = join(workDir, "clean" + (media.kind === "video" ? ".mp4" : extname(inputPath)));
  const signal: AbortSignal = AbortSignal.timeout(TIMEOUT_MS);
  const root: { repoRoot?: string } = repoRoot ? { repoRoot } : {};
  try {
    writeFileSync(inputPath, bytes);
    const match: WatermarkClassificationMatch | null = await classifyWatermarkWithScripts({
      inputPath,
      workDir,
      signal,
      ...root,
    });
    if (!match) return null;
    await runCustomWatermarkScript({
      scriptId: match.script.id,
      ...(match.script.version ? { scriptVersion: match.script.version } : {}),
      inputPath,
      outputPath,
      workDir,
      signal,
      ...root,
      onStep: () => undefined,
      onLog: () => undefined,
    });
    return { bytes: new Uint8Array(readFileSync(outputPath)), mime: media.kind === "video" ? "video/mp4" : media.mime };
  } finally {
    safeRm(workDir);
  }
}
