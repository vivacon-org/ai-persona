import type { JsonObject } from "../../src/modules/shared/domain/valueobject/json-value";
import { describe, expect, it } from "vitest";
import type { GeminiClient } from "../../src/modules/shared/infra/client/model/gemini-client";
import { GeminiWriter } from "../../src/modules/studio";

/** A Gemini client that records what it was asked and answers with the given JSON. */
function fakeClient(answer: JsonObject) {
  const asked: { system: string; text: string; imageCount: number; keys: string[] }[] = [];
  const client: GeminiClient = {
    json: async (
      _models: string[],
      system: string,
      text: string,
      images: Uint8Array[],
      schema: { properties: JsonObject },
    ) => {
      asked.push({ system, text, imageCount: images.length, keys: Object.keys(schema.properties) });
      return answer;
    },
  } as object as GeminiClient;
  return { client, asked };
}

const base: {
  shot: string;
  moment: string;
  pose: string;
  outfit: string;
  setting: string;
  lighting: string;
  camera: string;
  mood: string;
  caption: string;
  hashtags: string[];
  alt_text: string;
} = {
  shot: "selfie",
  moment: "laughing",
  pose: "p",
  outfit: "o",
  setting: "s",
  lighting: "l",
  camera: "c",
  mood: "m",
  caption: "Hi",
  hashtags: ["#a"],
  alt_text: "A woman",
};

describe("Gemini brief: photo or Reel", () => {
  it("a photo brief asks for the photo fields only", async () => {
    const {
      client,
      asked,
    }: { client: GeminiClient; asked: { system: string; text: string; imageCount: number; keys: string[] }[] } =
      fakeClient(base);
    const r: {
      brief: import("../../src/modules/studio/index").Brief;
      draft: { caption: string; hashtags: string[]; altText: string };
    } = await new GeminiWriter(client, ["m"]).brief(null, "", "");
    expect(asked[0]!.keys).not.toContain("action");
    expect(asked[0]!.system).toContain("a new and original photo");
    expect(r.brief).not.toHaveProperty("cameraMove");
  });

  it("a Reel brief says the picture is the cover frame and asks for action, camera movement and sound", async () => {
    const {
      client,
      asked,
    }: { client: GeminiClient; asked: { system: string; text: string; imageCount: number; keys: string[] }[] } =
      fakeClient({ ...base, action: "walks and turns", camera_move: "handheld", sound: "waves" });
    const r: {
      brief: import("../../src/modules/studio/index").Brief;
      draft: { caption: string; hashtags: string[]; altText: string };
    } = await new GeminiWriter(client, ["m"]).brief(new Uint8Array([1]), "", "", "video");
    expect(asked[0]!.system).toContain("only its cover frame");
    expect(asked[0]!.system).toContain("No watermarks anywhere in the video");
    expect(asked[0]!.keys).toEqual(expect.arrayContaining(["action", "camera_move", "sound"]));
    expect(r.brief).toMatchObject({ action: "walks and turns", cameraMove: "handheld", sound: "waves" });
  });

  it("a Reel brief with multiple frames sends all frames and describes them as sequential", async () => {
    const {
      client,
      asked,
    }: { client: GeminiClient; asked: { system: string; text: string; imageCount: number; keys: string[] }[] } =
      fakeClient({ ...base, action: "walks and turns", camera_move: "handheld", sound: "waves" });
    const frames: Uint8Array<ArrayBuffer>[] = [
      new Uint8Array([1]),
      new Uint8Array([2]),
      new Uint8Array([3]),
      new Uint8Array([4]),
      new Uint8Array([5]),
    ];
    const r: {
      brief: import("../../src/modules/studio/index").Brief;
      draft: { caption: string; hashtags: string[]; altText: string };
    } = await new GeminiWriter(client, ["m"]).brief(frames, "Reference video duration: ~10s.", "", "video");
    expect(asked[0]!.imageCount).toBe(5);
    expect(asked[0]!.system).toContain("5 evenly spaced frames from start to finish");
    expect(asked[0]!.system).toContain("second-by-second timeline");
    expect(asked[0]!.system).toContain("00:00-00:03");
    expect(asked[0]!.system).toContain("fits the mood and context");
    expect(asked[0]!.system).toContain("sing along");
    expect(asked[0]!.system).toContain("Actively lean into a sexy, alluring");
    expect(asked[0]!.text).toContain("5 sequential frames from the reference Reel");
    expect(r.brief).toMatchObject({ action: "walks and turns", cameraMove: "handheld", sound: "waves" });
  });

  it("a Reel brief missing a video field is refused (the prompt would be incomplete)", async () => {
    const {
      client,
    }: { client: GeminiClient; asked: { system: string; text: string; imageCount: number; keys: string[] }[] } =
      fakeClient({ ...base, action: "walks", camera_move: "", sound: "waves" });
    await expect(new GeminiWriter(client, ["m"]).brief(null, "", "", "video")).rejects.toThrow("camera_move");
  });
});
