import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { whichBin } from "@/modules/watermark/infra/bin";
import { cleanKnownWatermark } from "@/modules/watermark/infra/known-watermark";

const WIDTH = 720;
const HEIGHT = 1280;
/** Where Google Flow puts its star on a picture of this size, and how wide half of it is at some heights. */
const STAR: { x: number; y: number; size: number; alpha: number } = { x: 576, y: 1136, size: 48, alpha: 0.3 };
const HALF_WIDTHS: readonly number[] = [
  1, 0.9037, 0.7887, 0.6993, 0.6238, 0.5614, 0.4982, 0.4536, 0.3982, 0.3571, 0.3184, 0.2888, 0.252, 0.2249, 0.1979,
  0.1718, 0.1463, 0.1273, 0.1095, 0.0925, 0.0774, 0.0627, 0.0505, 0.0384, 0.02,
];

const dir: string = mkdtempSync(join(tmpdir(), "aip-known-wm-"));
const ffmpeg: string | null = whichBin("ffmpeg");

/** A soft picture, with or without the star. */
function picture(name: string, star: boolean): Uint8Array {
  const pixels: Uint8Array = new Uint8Array(WIDTH * HEIGHT * 3);
  for (let y: number = 0; y < HEIGHT; y++)
    for (let x: number = 0; x < WIDTH; x++) {
      const half: number = STAR.size / 2;
      const across: number = Math.abs(x + 0.5 - STAR.x - half) / half;
      const down: number = Math.abs(y + 0.5 - STAR.y - half) / half;
      const inside: boolean = star && down < 1 && across <= (HALF_WIDTHS[Math.floor(down * 24)] ?? 0);
      const base: number[] = [60 + (x / WIDTH) * 60, 70 + (y / HEIGHT) * 50, 110];
      base.forEach((value, channel) => {
        pixels[(y * WIDTH + x) * 3 + channel] = Math.round(inside ? value + (255 - value) * STAR.alpha : value);
      });
    }
  const path: string = join(dir, name);
  const size: string = `${WIDTH}x${HEIGHT}`;
  const args: string[] = ["-v", "error", "-y", "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", size, "-i", "-", path];
  expect(spawnSync(ffmpeg!, args, { input: pixels }).status).toBe(0);
  return new Uint8Array(readFileSync(path));
}

/** Brightness in the middle of the star and beside it. */
function contrast(bytes: Uint8Array): number {
  const args: string[] = ["-v", "error", "-i", "-", "-f", "rawvideo", "-pix_fmt", "gray", "-"];
  const gray: Uint8Array = spawnSync(ffmpeg!, args, { input: bytes, maxBuffer: 10_000_000 }).stdout;
  const at = (x: number, y: number): number => gray[y * WIDTH + x] ?? 0;
  return Math.abs(at(STAR.x + 24, STAR.y + 24) - at(STAR.x - 30, STAR.y + 24));
}

afterAll(() => rmSync(dir, { recursive: true, force: true }));

describe.skipIf(!ffmpeg || !whichBin("ffprobe"))("known watermarks", () => {
  it("takes the star of Google Flow off a picture, without AI", { timeout: 60_000 }, async () => {
    const marked: Uint8Array = picture("marked.png", true);
    expect(contrast(marked)).toBeGreaterThan(30);
    const clean = await cleanKnownWatermark("results/marked.png", marked);
    expect(clean?.mime).toBe("image/png");
    expect(contrast(clean!.bytes)).toBeLessThan(8);
  });

  it("leaves a picture without a mark alone", { timeout: 60_000 }, async () => {
    expect(await cleanKnownWatermark("results/clean.png", picture("clean.png", false))).toBeNull();
  });

  it("refuses a file that is no picture and no video", async () => {
    await expect(cleanKnownWatermark("results/notes.txt", new Uint8Array([1]))).rejects.toThrow("Not a picture");
  });
});
