import type { JsonObject } from "@/modules/shared/domain/valueobject/json-value";
import { describe, expect, it } from "vitest";
import type { TextAi } from "@/modules/shared/domain/port/text-ai";
import type { TextAiRequest } from "@/modules/shared/domain/valueobject/text-ai-request";
import { TextAiWriter } from "@/modules/studio";

/** A text AI that records what it was asked and answers with the given JSON. */
function fakeClient(answer: JsonObject): { client: TextAi; asked: TextAiRequest[] } {
  const asked: TextAiRequest[] = [];
  const client: TextAi = {
    listModels: async () => [],
    json: <T>(request: TextAiRequest) => {
      asked.push(request);
      return Promise.resolve(answer as T);
    },
  };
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

const part = {
  seconds: "6",
  pose: "at the fridge",
  outfit: "pajamas",
  setting: "kitchen",
  action: "00:00-00:02: opens the fridge; 00:02-00:06: jumps back",
  editing: "2 shots, cut at 00:02",
  camera_move: "still",
  sound: "fridge hum",
  dialogue: "00:03: 'Who did this?'",
  on_screen_text: "None",
};
const script = { ...base, concept: "a prank that backfires", music: "fast drums", parts: [part] };
const bytes: Uint8Array = new Uint8Array([1]);
const keysOf = (request: TextAiRequest | undefined): string[] => Object.keys(request?.schema.properties ?? {});

describe("the brief: photo, Reel or only its cover", () => {
  it("a photo brief asks for the photo fields only", async () => {
    const { client, asked } = fakeClient(base);
    const { brief } = await new TextAiWriter(client).brief({ type: "image", bytes }, "", "");
    expect(keysOf(asked[0])).toContain("moment");
    expect(keysOf(asked[0])).not.toContain("action");
    expect(asked[0]!.system).toContain("a new and original photo");
    expect(asked[0]!.images).toEqual([bytes]);
    expect(brief).not.toHaveProperty("cameraMove");
    expect(brief).not.toHaveProperty("writtenFrom");
  });

  it("a Reel is sent as a video and its script is followed, without the reference person", async () => {
    const { client, asked } = fakeClient(script);
    const { brief } = await new TextAiWriter(client).brief({ type: "video", video: bytes }, "", "");
    expect(asked[0]!.video).toEqual(bytes);
    expect(asked[0]!.images).toEqual([]);
    expect(asked[0]!.system).toContain("the same hook, events, order, timing, gestures, camera and cuts");
    expect(asked[0]!.system).toContain("Never describe the face, identity");
    expect(asked[0]!.system).toContain("No watermarks anywhere in the video");
    expect(brief).toMatchObject({
      outfit: "pajamas",
      music: "fast drums",
      parts: [{ seconds: 6, action: part.action, cameraMove: "still", dialogue: part.dialogue }],
      textMode: "reference",
      writtenFrom: "video",
    });
    expect(brief.parts?.[0]).not.toHaveProperty("onScreenText"); // the model said there is none
  });

  it("a video prompt holds no sample gestures, which the model copied into every video", async () => {
    const { client, asked } = fakeClient(script);
    await new TextAiWriter(client).brief({ type: "video", video: bytes }, "", "");
    expect(asked[0]!.system).not.toMatch(/over her shoulder|glancing back|smiles softly|tucks her hair/);
  });

  it("with only the cover, the AI is told so and the brief is marked as a guess", async () => {
    const { client, asked } = fakeClient(script);
    const { brief } = await new TextAiWriter(client).brief({ type: "cover", bytes }, "", "");
    expect(asked[0]!.images).toEqual([bytes]);
    expect(asked[0]!.video).toBeUndefined();
    expect(asked[0]!.system).toContain("only the cover picture");
    expect(brief.writtenFrom).toBe("cover");
  });

  it("a long Reel keeps its parts, each within what Flow can make", async () => {
    const { client } = fakeClient({
      ...script,
      parts: ["45", "1", "about ten"].map((seconds) => ({ ...part, seconds, on_screen_text: "top: 'wait for it'" })),
    });
    const { brief } = await new TextAiWriter(client).brief({ type: "video", video: bytes }, "", "");
    expect(brief.parts?.map(({ seconds }) => seconds)).toEqual([10, 3, 10]);
    expect(brief.parts?.[2]?.onScreenText).toContain("wait for it");
  });

  it("asks for the text the user chose", async () => {
    const { client, asked } = fakeClient(script);
    for (const mode of ["none", "reference", "catchy"] as const)
      await new TextAiWriter(client).brief({ type: "video", video: bytes }, "", "", mode);
    expect(asked[0]!.video).toBe(bytes);
    expect(asked.map(({ system }) => /on_screen_text: (always|every|the texts)/.exec(system)?.[1])).toEqual([
      "always",
      "every",
      "the texts",
    ]);
  });

  it("a Reel brief missing a field or its parts is refused (the prompt would be incomplete)", async () => {
    const incomplete: [JsonObject, string][] = [
      [{ ...script, parts: [{ ...part, camera_move: "" }] }, "camera_move"],
      [{ ...script, parts: [] }, "parts"],
    ];
    for (const [answer, missing] of incomplete) {
      const { client } = fakeClient(answer);
      await expect(new TextAiWriter(client).brief({ type: "video", video: bytes }, "", "")).rejects.toThrow(missing);
    }
  });

  it("a new caption reads the scene, not the parts", async () => {
    const { client, asked } = fakeClient(script);
    const writer: TextAiWriter = new TextAiWriter(client);
    await writer.caption((await writer.brief({ type: "video", video: bytes }, "", "")).brief, "", "");
    expect(asked[1]!.text).toContain("concept: a prank");
    expect(asked[1]!.text).not.toContain("[object");
  });
});
