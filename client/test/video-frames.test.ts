import { describe, expect, it } from "vitest";
import { frameTimestamps } from "@/shared/lib/video-frames";

describe("video frame sampling", () => {
  it("samples evenly spaced video frame timestamps and handles short or invalid durations", () => {
    expect(frameTimestamps(10, 5)).toEqual([1, 3, 5, 7, 9]);
    expect(frameTimestamps(0.1, 5)).toEqual([0.01, 0.03, 0.05]);
    expect(frameTimestamps(0, 5)).toEqual([0]);
    expect(frameTimestamps(Number.NaN, 5)).toEqual([0]);
  });
});
