import { describe, expect, it } from "vitest";
import { GeminiWriter, type GeminiClient } from "../src/infra/gemini";

/** A Gemini client that records what it was asked and answers with the given JSON. */
function fakeClient(answer: Record<string, unknown>) {
  const asked: { system: string; keys: string[] }[] = [];
  const client = {
    json: async (_models: string[], system: string, _text: string, _images: Uint8Array[], schema: { properties: Record<string, unknown> }) => {
      asked.push({ system, keys: Object.keys(schema.properties) });
      return answer;
    },
  } as unknown as GeminiClient;
  return { client, asked };
}

const base = { shot: "selfie", moment: "laughing", pose: "p", outfit: "o", setting: "s", lighting: "l", camera: "c", mood: "m",
  caption: "Hi", hashtags: ["#a"], alt_text: "A woman" };

describe("Gemini brief: photo or Reel", () => {
  it("a photo brief asks for the photo fields only", async () => {
    const { client, asked } = fakeClient(base);
    const r = await new GeminiWriter(client, ["m"]).brief(null, "", "");
    expect(asked[0].keys).not.toContain("action");
    expect(asked[0].system).toContain("a new and original photo");
    expect(r.brief).not.toHaveProperty("cameraMove");
  });

  it("a Reel brief says the picture is the cover frame and asks for action, camera movement and sound", async () => {
    const { client, asked } = fakeClient({ ...base, action: "walks and turns", camera_move: "handheld", sound: "waves" });
    const r = await new GeminiWriter(client, ["m"]).brief(new Uint8Array([1]), "", "", "video");
    expect(asked[0].system).toContain("only its cover frame");
    expect(asked[0].system).toContain("No text, logos or watermarks anywhere in the video");
    expect(asked[0].keys).toEqual(expect.arrayContaining(["action", "camera_move", "sound"]));
    expect(r.brief).toMatchObject({ action: "walks and turns", cameraMove: "handheld", sound: "waves" });
  });

  it("a Reel brief missing a video field is refused (the prompt would be incomplete)", async () => {
    const { client } = fakeClient({ ...base, action: "walks", camera_move: "", sound: "waves" });
    await expect(new GeminiWriter(client, ["m"]).brief(null, "", "", "video")).rejects.toThrow("camera_move");
  });
});
