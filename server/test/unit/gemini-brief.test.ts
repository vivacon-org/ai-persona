import type { JsonObject } from "@/modules/shared/domain/valueobject/json-value";
import { describe, expect, it } from "vitest";
import type { TextAi } from "@/modules/shared/domain/port/text-ai";
import type { TextAiRequest } from "@/modules/shared/domain/valueobject/text-ai-request";
import { TextAiWriter } from "@/modules/studio";

/** A text AI that records what it was asked and answers with the given JSON. */
function fakeClient(answer: JsonObject, takes: JsonObject[] | Error = []): { client: TextAi; asked: TextAiRequest[] } {
  const asked: TextAiRequest[] = [];
  const client: TextAi = {
    listModels: async () => [],
    json: <T>(request: TextAiRequest) => {
      if (request.schema.properties?.["takes"])
        return takes instanceof Error ? Promise.reject(takes) : Promise.resolve({ takes } as T);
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

const shot = {
  start: "0",
  end: "2.0",
  cut: "yes",
  pose: "at the fridge",
  action: "opens the fridge",
  outfit: "pajamas",
  camera_angle: "chest height, level, from the front",
  camera_distance: "2 m",
  frame_top: "10%",
  frame_bottom: "knees",
  composition: "center",
  background: "small kitchen, white fridge on the left",
  camera_move: "locked off, no movement",
  sound: "fridge hum",
  dialogue: "None",
};
const next = { ...shot, start: "2.0", end: "6", cut: "no", action: "jumps back", dialogue: "'Who did this?'" };
const script = {
  ...base,
  concept: "a prank that backfires",
  look: "warm",
  music: "fast drums",
  cuts: [],
  shots: [shot, next],
};
const bytes: Uint8Array = new Uint8Array([1]);
const keysOf = (request: TextAiRequest | undefined): string[] => Object.keys(request?.schema.properties ?? {});

describe("the brief: photo, Reel or only its cover", () => {
  it("a photo is remade: the same clothes, place and light, in its own shape, and no taste of ours", async () => {
    const png: Uint8Array = new Uint8Array(32);
    png.set([0x89, 0x50, 0x4e, 0x47]);
    new DataView(png.buffer).setUint32(16, 1440);
    new DataView(png.buffer).setUint32(20, 1440);
    const { client, asked } = fakeClient({ ...base, look: "warm, low contrast" });
    const { brief } = await new TextAiWriter(client).brief({ type: "image", bytes: png }, "", "");
    const [request] = asked;
    expect(keysOf(request)).toContain("look");
    expect(request!.system).toContain("the same clothes, pose, place, objects, light, colors and framing");
    expect(request!.system).toContain("every garment and accessory exactly as in the reference");
    expect(request!.system).toContain("Never describe the face, identity");
    expect(request!.system).not.toMatch(/new and original|alluring|Malta|recent posts/);
    expect(request!.temperature).toBe(0.3);
    expect(brief).toMatchObject({ remake: true, look: "warm, low contrast", size: { width: 1080, height: 1080 } });
  });

  it("a Reel and its cover are remade in the same clothes too", async () => {
    for (const reference of [
      { type: "video", video: bytes },
      { type: "cover", bytes },
    ] as const) {
      const { client, asked } = fakeClient(script);
      const { brief } = await new TextAiWriter(client).brief(reference, "", "");
      expect(asked[0]!.system).toContain("every garment and accessory exactly as in the reference");
      expect(asked[0]!.system).not.toContain("alluring");
      expect(brief.remake).toBe(true);
    }
  });

  it("a remake asks for everybody else in the reference, and an original does not", async () => {
    const others: string = "One woman on her right, holding a fish of her own";
    const references = [
      { type: "image", bytes },
      { type: "video", video: bytes },
      { type: "cover", bytes },
    ] as const;
    for (const reference of references) {
      const { client, asked } = fakeClient({ ...script, others });
      const { brief } = await new TextAiWriter(client).brief(reference, "", "");
      expect(keysOf(asked[0])).toContain("others");
      expect(asked[0]!.system).toContain("- others: every other person");
      expect(asked[0]!.system).toContain("never leave anybody out");
      expect(brief.others).toBe(others);
    }
    for (const nobody of ["none", "None.", "Nobody else", "no other people", ""]) {
      const { client } = fakeClient({ ...base, others: nobody });
      const { brief } = await new TextAiWriter(client).brief({ type: "image", bytes }, "", "");
      expect(brief).not.toHaveProperty("others");
    }
    for (const reference of [references[0], references[2]]) {
      const { client, asked } = fakeClient(script);
      await new TextAiWriter(client).brief(reference, "", "", "original");
      expect(keysOf(asked[0])).not.toContain("others");
      expect(asked[0]!.system).not.toContain("- others: ");
    }
  });

  it("an original takes only the idea of a photo", async () => {
    const { client, asked } = fakeClient(base);
    const { brief } = await new TextAiWriter(client).brief({ type: "image", bytes }, "", "", "original");
    expect(brief).not.toHaveProperty("remake");
    expect(keysOf(asked[0])).toContain("moment");
    expect(keysOf(asked[0])).not.toContain("action");
    expect(asked[0]!.system).toContain("a new and original photo");
    expect(asked[0]!.images).toEqual([bytes]);
    expect(brief).not.toHaveProperty("cameraMove");
    expect(brief).not.toHaveProperty("writtenFrom");
  });

  it("keeps how the reference is made; a phone picture, or no answer, has the everyday wording", async () => {
    const styleOf = async (medium?: string, style: string = "inked, flat colors"): Promise<JsonObject> => {
      const { client } = fakeClient({ ...base, style, ...(medium === undefined ? {} : { medium }) });
      const { brief } = await new TextAiWriter(client).brief({ type: "image", bytes }, "", "");
      return { medium: brief.medium ?? null, style: brief.style ?? null };
    };
    expect(await styleOf("art")).toEqual({ medium: "art", style: "inked, flat colors" });
    expect(await styleOf('"Photo"')).toEqual({ medium: "photo", style: "inked, flat colors" });
    for (const phone of ["phone", "Phone photo", "", undefined])
      expect(await styleOf(phone)).toEqual({ medium: null, style: null });
    expect(await styleOf("art", "none")).toEqual({ medium: null, style: null });
  });

  it("asks for the medium first, and for an original design when it is art", async () => {
    const photo = fakeClient(base);
    await new TextAiWriter(photo.client).brief({ type: "image", bytes }, "", "");
    const reel = fakeClient({ ...script, medium: "art", style: "soft 3D animation" });
    const { brief } = await new TextAiWriter(reel.client).brief({ type: "video", video: bytes }, "", "");
    expect(brief).toMatchObject({ medium: "art", style: "soft 3D animation" });
    for (const [request] of [photo.asked, reel.asked]) {
      expect(keysOf(request).slice(0, 2)).toEqual(["medium", "style"]);
      expect(request!.system).toContain("Never the costume, emblem, props, hairstyle, name or world of a known");
    }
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
      setting: shot.background,
      parts: [
        {
          seconds: 6,
          shots: [
            {
              start: 0,
              end: 2,
              cut: true,
              cameraAngle: shot.camera_angle,
              cameraDistance: "2 m",
              frameBottom: "knees",
            },
            { start: 2, end: 6, cut: false, action: "jumps back", dialogue: "'Who did this?'" },
          ],
        },
      ],
      writtenFrom: "video",
    });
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

  it("asks where the camera is, how far away, what the picture cuts off and what is around her", async () => {
    const { client, asked } = fakeClient(script);
    await new TextAiWriter(client).brief({ type: "video", video: bytes }, "", "");
    for (const field of ["camera_angle", "camera_distance", "frame_top", "frame_bottom", "composition", "background"])
      expect(asked[0]!.system).toContain(`- ${field}: `);
    expect(asked[0]!.system).toContain("the metres between the camera and her");
    expect(keysOf(asked[0]).indexOf("cuts")).toBeLessThan(keysOf(asked[0]).indexOf("shots")); // cuts are found first
  });

  it("a shot is a cut when the cut list says so, and an unchanged field is filled in", async () => {
    const { client } = fakeClient({
      ...script,
      cuts: ["00:02.1: other wall behind her"],
      shots: [shot, { ...next, background: "same" }],
    });
    const { brief } = await new TextAiWriter(client).brief({ type: "video", video: bytes }, "", "");
    expect(brief.parts?.[0]?.shots[1]).toMatchObject({ cut: true, background: shot.background });
  });

  it("measured takes are given to the script writer and count as cuts; without them the script is still written", async () => {
    const { client, asked } = fakeClient(script, [{ start: "0.0" }, { start: "2.0", lower_edge: "upper thighs" }]);
    const { brief } = await new TextAiWriter(client).brief({ type: "video", video: bytes }, "", "");
    expect(asked[0]!.text).toContain("upper thighs");
    expect(brief.parts?.[0]?.shots[1]?.cut).toBe(true);
    const busy = fakeClient(script, new Error("HTTP 503"));
    const plain = await new TextAiWriter(busy.client).brief({ type: "video", video: bytes }, "", "");
    expect(plain.brief.parts?.[0]?.shots).toHaveLength(2);
  });

  it("leaves the captions of the reference out", async () => {
    const { client, asked } = fakeClient(script);
    await new TextAiWriter(client).brief({ type: "video", video: bytes }, "", "");
    expect(asked[0]!.system).toContain("The new video has no text on it");
    expect(asked[0]!.system).not.toContain("on_screen_text");
  });

  it("a Reel brief missing a field or its shots is refused (the prompt would be incomplete)", async () => {
    const incomplete: [JsonObject, string][] = [
      [{ ...script, shots: [{ ...shot, camera_distance: "" }] }, "camera_distance"],
      [{ ...script, shots: [] }, "shots"],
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
