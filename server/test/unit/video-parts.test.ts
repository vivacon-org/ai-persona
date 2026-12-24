import { describe, expect, it } from "vitest";
import { toParts } from "@/modules/studio/domain/service/video-parts";
import type { BriefPart } from "@/modules/studio/domain/valueobject/brief-part";
import type { VideoShot } from "@/modules/studio/domain/valueobject/video-shot";
import { mp4Cuts, mp4Seconds } from "@/modules/studio/infra/client/mp4-timing";

/** Shots that end at the given seconds; a negative end means the take goes on into that shot. */
const shotsTo = (...ends: number[]): VideoShot[] =>
  ends.map((end, index) => ({
    start: Math.abs(ends[index - 1] ?? 0),
    end: Math.abs(end),
    cut: end > 0,
    pose: "p",
    action: `a${index}`,
    outfit: "o",
    cameraAngle: "eye level",
    cameraDistance: "2 m",
    frameTop: "10%",
    frameBottom: "knees",
    composition: "center",
    background: "b",
    cameraMove: "still",
    sound: "s",
  }));
const lengths = (parts: BriefPart[]): number[] => parts.map(({ seconds }) => seconds);

describe("a video is split into as few Flow clips as possible", () => {
  it("a video of up to 10 seconds is one clip, however many shots it has", () => {
    expect(lengths(toParts(shotsTo(2, 4, 6.1, 8.7)))).toEqual([9]);
    expect(lengths(toParts(shotsTo(3, 6, 10.4)))).toEqual([10]);
    expect(toParts([])).toEqual([]);
  });

  it("a longer one gets clips of similar length, each timed from 0", () => {
    const parts: BriefPart[] = toParts(shotsTo(3, 6, 9, 12));
    expect(lengths(parts)).toEqual([6, 6]);
    expect(parts[1]?.shots.map(({ start, end }) => [start, end])).toEqual([
      [0, 3],
      [3, 6],
    ]);
  });

  it("splits at a cut rather than in the middle of a take", () => {
    expect(lengths(toParts(shotsTo(5, 6, -7, -12)))).toEqual([5, 7]);
  });

  it("one take longer than a clip becomes equal pieces", () => {
    const parts: BriefPart[] = toParts(shotsTo(24));
    expect(lengths(parts)).toEqual([8, 8, 8]);
    expect(parts[1]?.shots[0]).toMatchObject({ start: 0, end: 8, cut: false });
    expect(parts[1]?.shots[0]?.action).toContain("stretch 2 of 3");
  });

  it("stops at 12 clips", () => {
    expect(toParts(shotsTo(200))).toHaveLength(12);
  });
});

describe("the length and the cuts of an MP4", () => {
  const u32 = (value: number): number[] => [value >>> 24, (value >>> 16) & 255, (value >>> 8) & 255, value & 255];
  const text = (letters: string): number[] => [...letters].map((letter) => letter.charCodeAt(0));
  const box = (type: string, ...body: number[]): number[] => [...u32(body.length + 8), ...text(type), ...body];
  const zeros = (count: number): number[] => Array.from({ length: count }, () => 0);
  it("is read from its header", () => {
    const header: number[] = box("mvhd", ...zeros(12), 0, 0, 3, 232, 0, 0, 34, 6, ...zeros(20)); // 8710 / 1000
    expect(mp4Seconds(new Uint8Array([...box("ftyp", 1, 2), ...box("moov", ...header)]))).toBeCloseTo(8.71);
  });
  it("is unknown for a broken file", () => {
    expect(mp4Seconds(new Uint8Array([1]))).toBeNull();
    expect(mp4Seconds(new Uint8Array(zeros(40)))).toBeNull();
    expect(mp4Seconds(new Uint8Array(box("moov", ...box("mvhd", 0, 0))))).toBeNull();
  });
  /** A video track of 10 frames a second. */
  const track = (handler: string, sizes: number[], keys: number[]): number[] =>
    box(
      "trak",
      ...box(
        "mdia",
        ...box("mdhd", ...zeros(12), ...u32(10), ...u32(sizes.length), ...zeros(4)),
        ...box("hdlr", ...zeros(8), ...text(handler), ...zeros(12)),
        ...box(
          "minf",
          ...box(
            "stbl",
            ...box("stts", ...zeros(4), ...u32(1), ...u32(sizes.length), ...u32(1)),
            ...box("stss", ...zeros(4), ...u32(keys.length), ...keys.flatMap(u32)),
            ...box("stsz", ...zeros(8), ...u32(sizes.length), ...sizes.flatMap(u32)),
          ),
        ),
      ),
    );
  it("a frame much larger than those around it is a cut; a key frame is not", () => {
    const sizes: number[] = Array.from({ length: 40 }, (_, index) => ({ 0: 9000, 12: 3000, 25: 9000 })[index] ?? 1000);
    const file = (...tracks: number[][]): Uint8Array => new Uint8Array(box("moov", ...tracks.flat()));
    expect(mp4Cuts(file(track("soun", [1, 2], []), track("vide", sizes, [1, 26])))).toEqual([1.2]);
    expect(mp4Cuts(file(track("soun", sizes, [])))).toEqual([]);
    expect(mp4Cuts(new Uint8Array([1, 2, 3]))).toEqual([]);
  });
});
