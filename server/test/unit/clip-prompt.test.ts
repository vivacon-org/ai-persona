import { describe, expect, it } from "vitest";
import { type Brief, clipSeconds, firstFramePrompt, motionPrompt } from "@/modules/studio";
import type { VideoShot } from "@/modules/studio/domain/valueobject/video-shot";
import { brief } from "../support/helpers";

const take: VideoShot = {
  start: 0,
  end: 3,
  cut: true,
  pose: "at the window",
  action: "she opens the curtains",
  outfit: "linen pajamas",
  background: "small bedroom, plants on the sill",
  cameraAngle: "eye level",
  cameraDistance: "2 m",
  cameraMove: "slow step closer",
  frameTop: "just above her head",
  frameBottom: "knees",
  composition: "right third",
  dialogue: "",
  sound: "birds outside",
};
const withShots = (...shots: VideoShot[]): Brief => ({
  ...brief,
  parts: [{ seconds: shots.at(-1)!.end, shots }],
});

describe("prompts of a generated clip", () => {
  it("cover the first take only: one picture cannot start what comes after a cut", () => {
    const script: Brief = withShots(
      take,
      { ...take, start: 3, end: 6.4, cut: false, action: "she turns around and laughs", dialogue: "Good morning!" },
      { ...take, start: 6.4, end: 9, cut: true, action: "she rides a bicycle", background: "a street" },
    );
    expect(clipSeconds(script)).toBe(6);
    const motion: string = motionPrompt(script);
    expect(motion).toContain("[0-3s] she opens the curtains.");
    expect(motion).toContain("[3-6s] she turns around and laughs.");
    expect(motion).toContain("Speech, with matching lip movement: Good morning!");
    expect(motion).not.toContain("bicycle");
    expect(motion).not.toContain("Nobody speaks");
  });

  it("stay within what the video models take: 4 to 10 seconds", () => {
    expect(clipSeconds(withShots({ ...take, end: 1.5 }))).toBe(4);
    expect(clipSeconds(withShots({ ...take, end: 14 }))).toBe(10);
  });

  it("the first frame of a remake keeps the clothes and the look of the reference, with no phone wording of ours", () => {
    const script: Brief = { ...withShots(take), look: "saturated colors, studio light", writtenFrom: "video" };
    const frame: string = firstFramePrompt(script);
    expect(frame).toContain("exact remake");
    expect(frame).toContain("Outfit: linen pajamas. Exactly these clothes");
    expect(frame).toContain("Picture: saturated colors, studio light.");
    expect(frame).not.toMatch(/freckles|studio lighting|oversaturated|not a professional shoot/);
    expect(motionPrompt(script)).toContain("exact remake");
    expect(firstFramePrompt({ ...script, writtenFrom: "cover" })).toContain("freckles"); // an original idea
  });

  it("the first frame shows the start: the action has not happened yet, and there is no text in it", () => {
    const frame: string = firstFramePrompt(withShots(take));
    expect(frame).toContain("Pose: at the window.");
    expect(frame).toContain("About to happen, not yet visible: she opens the curtains.");
    expect(frame).toContain("Lower edge of the picture, lowest visible part of her: knees.");
    expect(frame).toMatch(/Avoid: .*captions, text, logos, watermarks/);
  });
});
