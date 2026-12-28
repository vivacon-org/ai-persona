import { mkdtempSync } from "node:fs";
import { testContainer, testPlatform } from "../support/test-platform";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import type {
  GenerateImageInput,
  GenerateVideoInput,
  ImageGenerator,
  CharacterMedia,
  StylePreset,
} from "@/modules/character";
import type { Brief, Candidate, FlowResult } from "@/modules/studio";
import { CandidateRepoImpl, CandidatesService, ResultRepoImpl } from "@/modules/studio";
import { PostRepoImpl } from "@/modules/trends";
import { makeApp } from "@/app/app";
import { type Container } from "@/app/build";
import { localRuntime } from "@/app/container";
import type { Runtime } from "@/app/runtime";
import { brief, FakeAi, MemoryStore, persona, testConfig } from "../support/helpers";
import { fakePlugin } from "../support/fake-plugin";

type Library = {
  media: CharacterMedia[];
  presets: StylePreset[];
  generation: { enabled: boolean; references: number };
  limits: { media: number; references: number; presets: number };
};

class FakeImageGenerator implements ImageGenerator {
  inputs: GenerateImageInput[] = [];
  async generate(input: GenerateImageInput) {
    this.inputs.push(input);
    return {
      bytes: new Uint8Array([0x89, 0x50, 0x4e, 0x47, 9, 9]),
      mimeType: "image/png",
      width: input.width,
      height: input.height,
    };
  }
}

// Persona tab: the character's gallery (pinned images become identity references), style presets, and image generation.
describe("persona library and image generation", () => {
  let app: ReturnType<typeof makeApp>;
  let cont: Container;
  let rt: Runtime;
  let cookie: string = "";
  const generator: FakeImageGenerator = new FakeImageGenerator();
  const clips: GenerateVideoInput[] = [];
  const jpeg: Uint8Array<ArrayBuffer> = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);
  const send: (path: string, init?: RequestInit) => Response | Promise<Response> = (
    path: string,
    init: RequestInit = {},
  ) => app.request(path, { ...init, headers: { ...(init.headers as Record<string, string>), cookie } });
  const json: (path: string, method: string, payload: object) => Response | Promise<Response> = (
    path: string,
    method: string,
    payload: object,
  ) => send(path, { method, body: JSON.stringify(payload), headers: { "Content-Type": "application/json" } });
  const upload: (type: string, query?: string) => Response | Promise<Response> = (type: string, query = "") =>
    send("/api/persona/media" + query, { method: "POST", body: jpeg, headers: { "Content-Type": type } });
  const library: () => Promise<Library> = async () => (await (await send("/api/persona/library")).json()) as Library;

  beforeAll(async () => {
    const config: ReturnType<typeof testConfig> = testConfig(mkdtempSync(join(tmpdir(), "aip-persona-")));
    rt = {
      ...(await localRuntime(config, ":memory:")),
      characterRefStore: null,
      plugins: [
        fakePlugin("pictures", ["image-ai"], { imageAi: generator }, true),
        fakePlugin(
          "clips",
          ["video-ai"],
          {
            videoAi: {
              generate: async (input) => {
                clips.push(input);
                return { bytes: new Uint8Array([7, 7]), mimeType: "video/mp4", width: 720, height: 1280 };
              },
            },
          },
          true,
        ),
      ],
    };
    cont = testContainer(config, rt);
    await cont.tuningService.load();
    app = makeApp(testPlatform(cont));
    await testPlatform(cont).accountService.setOwnerAccount("owner@example.com", "correct horse");
    const res: Response = await app.request("/api/auth/login", {
      method: "POST",
      body: JSON.stringify({ email: "owner@example.com", password: "correct horse" }),
      headers: { "Content-Type": "application/json" },
    });
    cookie = res.headers.get("set-cookie")!.split(";")[0] ?? "";
  });

  it("needs a login", async () => {
    expect((await app.request("/api/persona/library")).status).toBe(401);
  });

  it("starts with the starter presets and an empty gallery", async () => {
    const view: Library = await library();
    expect(view.media).toEqual([]);
    expect(view.presets.map((preset) => preset.name)).toEqual(
      expect.arrayContaining(["Cozy", "Joyful", "Action", "Unconventional"]),
    );
    expect(view.presets.every((preset) => preset.mood && preset.wardrobe && preset.setting && preset.camera)).toBe(
      true,
    );
    expect(view.generation).toEqual({ enabled: true, references: 0 });
    expect(view.limits.references).toBe(4);
  });

  it("gallery: images only; the first 4 are pinned as references; pin, note and remove", async () => {
    const first: CharacterMedia = (await (
      await upload("image/jpeg", "?w=800&h=1000&note=front")
    ).json()) as CharacterMedia;
    expect(first).toMatchObject({ kind: "image", reference: true, width: 800, height: 1000, note: "front" });
    expect(first.file).toBe(`persona/${first.id}.jpg`);
    expect([...(await rt.media.read(first.file))]).toEqual([...jpeg]);
    expect((await upload("video/mp4")).status).toBe(400); // videos are not accepted
    for (let i: number = 0; i < 3; i++) expect((await upload("image/png")).status).toBe(200);
    const fifth: CharacterMedia = (await (await upload("image/webp")).json()) as CharacterMedia;
    expect(fifth.reference).toBe(false); // 4 are pinned already
    expect((await library()).generation.references).toBe(4);

    expect((await json(`/api/persona/media/${fifth.id}`, "PATCH", { reference: true })).status).toBe(409);
    expect((await json(`/api/persona/media/${first.id}`, "PATCH", { reference: false })).status).toBe(200);
    const pinned: CharacterMedia = (await (
      await json(`/api/persona/media/${fifth.id}`, "PATCH", { reference: true, note: "profile, left side" })
    ).json()) as CharacterMedia;
    expect(pinned).toMatchObject({ reference: true, note: "profile, left side" });

    expect((await send(`/api/persona/media/${first.id}`, { method: "DELETE" })).status).toBe(200);
    await expect(rt.media.read(first.file)).rejects.toThrow();
    expect((await send(`/api/persona/media/${first.id}`, { method: "DELETE" })).status).toBe(404);
    expect((await upload("text/plain")).status).toBe(400);
    // The stored files are served like every other media file.
    expect((await send(`/media/${fifth.file}`)).headers.get("content-type")).toBe("image/webp");
  });

  it("presets: create, edit and remove; a name is required and unique", async () => {
    const created: StylePreset = (await (
      await json("/api/persona/presets", "POST", { name: " Beach day ", emoji: "🏖️", mood: "sunny", extra: "ignored" })
    ).json()) as StylePreset;
    expect(created).toMatchObject({ name: "Beach day", emoji: "🏖️", mood: "sunny", wardrobe: "", camera: "" });
    expect((await json("/api/persona/presets", "POST", { name: "beach DAY" })).status).toBe(409);
    expect((await json("/api/persona/presets", "POST", { mood: "no name" })).status).toBe(400);
    const edited: StylePreset = (await (
      await json(`/api/persona/presets/${created.id}`, "PUT", { wardrobe: "bikini and a linen shirt" })
    ).json()) as StylePreset;
    expect(edited).toMatchObject({ name: "Beach day", mood: "sunny", wardrobe: "bikini and a linen shirt" });
    expect((await json("/api/persona/presets/nope", "PUT", { name: "x" })).status).toBe(404);
    expect((await send(`/api/persona/presets/${created.id}`, { method: "DELETE" })).status).toBe(200);
    expect((await library()).presets.some((preset) => preset.id === created.id)).toBe(false);
  });

  it("free idea: sends her look, the preset and the pinned references to the image model, and returns the picture", async () => {
    await json("/api/persona", "PUT", { text: "Name: Celine\nVoice: warm", look: "Long dark wavy hair, green eyes" });
    const res: Response = await json("/api/persona/render", "POST", {
      scene: "eating ramen at a tiny bar",
      presetId: "starter-cozy",
      width: 1024,
      height: 99999,
    });
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("image/png");
    expect(new Uint8Array(await res.arrayBuffer())[0]).toBe(0x89);
    const input: GenerateImageInput = generator.inputs.at(-1)!;
    expect(input.references).toHaveLength(4);
    expect(input.width).toBe(1024);
    expect(input.height).toBe(2048); // clamped
    expect(input.prompt).toContain("input_image_0 to input_image_3");
    expect(input.prompt).toContain("Long dark wavy hair");
    expect(input.prompt).not.toContain("Voice: warm"); // the look is filled in: the long profile stays out
    expect(input.prompt).toContain('Style "Cozy"');
    expect(input.prompt).toContain("eating ramen at a tiny bar");
    expect(input.prompt).toContain("phone photo");

    expect((await json("/api/persona/render", "POST", {})).status).toBe(400);
    expect((await json("/api/persona/render", "POST", { scene: "x", presetId: "gone" })).status).toBe(404);
  });

  it("Studio: generates from the Step 1 prompt with the prompt's preset, and saves the picture for review", async () => {
    await new CandidateRepoImpl(rt.database, "owner").save({
      id: "idea",
      postId: "p",
      mediaIndex: 0,
      media: [{ type: "IMAGE", url: "https://cdn/x.jpg", thumbnailUrl: null }],
      ideas: [{ brief, prompt: "Pose: sitting on the stairs", draft: null, at: 1, presetId: "starter-action" }],
      status: "prompted",
      error: null,
      createdAt: Date.now(),
    } satisfies Candidate);
    const res: Response = await json("/api/candidates/idea/generate-image", "POST", { direction: "hair up" });
    expect(res.status).toBe(200);
    const result: FlowResult = (await res.json()) as FlowResult;
    expect(result).toMatchObject({ candidateId: "idea", status: "pending", width: 1080, height: 1350 });
    expect(result.file).toMatch(/^results\/.+\.png$/);
    const input: GenerateImageInput = generator.inputs.at(-1)!;
    expect(input.prompt).toContain("Pose: sitting on the stairs");
    expect(input.prompt).toContain('Style "Action"');
    expect(input.prompt).toContain("Extra direction: hair up");
    expect(input.prompt).not.toContain("phone photo."); // the Studio prompt brings its own photo instructions

    // Without a chosen size, a remake has the shape of its reference.
    const candidates: CandidateRepoImpl = new CandidateRepoImpl(rt.database, "owner");
    const saved: Candidate = (await candidates.find("idea"))!;
    const remake: Brief = { ...brief, remake: true, size: { width: 1080, height: 720 } };
    await candidates.save({ ...saved, id: "wide", ideas: [{ ...saved.ideas[0]!, brief: remake }] });
    await json("/api/candidates/wide/generate-image", "POST", {});
    expect(generator.inputs.at(-1)).toMatchObject({ width: 1080, height: 720 });
    await json("/api/candidates/wide/generate-image", "POST", { width: 1024, height: 1024 });
    expect(generator.inputs.at(-1)).toMatchObject({ width: 1024, height: 1024 });

    // "No preset" chosen in Step 2 wins over the prompt's preset.
    await json("/api/candidates/idea/generate-image", "POST", { presetId: null });
    expect(generator.inputs.at(-1)!.prompt).not.toContain('Style "');
  });

  it("Studio: the idea of a Reel becomes a first frame, then a clip that starts with it", async () => {
    const candidates: CandidateRepoImpl = new CandidateRepoImpl(rt.database, "owner");
    const photo: Candidate = (await candidates.find("idea"))!;
    expect((await json("/api/candidates/idea/first-frame", "POST", {})).status).toBe(400); // the idea of a photo
    await candidates.save({ ...photo, id: "reel", ideas: [{ ...photo.ideas[0]!, kind: "video" }] });

    const made: Response = await json("/api/candidates/reel/first-frame", "POST", { direction: "hair up" });
    expect(made.status).toBe(200);
    const frame: FlowResult = (await made.json()) as FlowResult;
    expect(frame).toMatchObject({ candidateId: "reel", status: "pending", width: 1080, height: 1920 });
    expect(generator.inputs.at(-1)!.prompt).toContain("Extra direction: hair up");

    const res: Response = await json("/api/candidates/reel/clip", "POST", { frameId: frame.id });
    expect(res.status).toBe(200);
    const clip: FlowResult = (await res.json()) as FlowResult;
    expect(clip.file).toMatch(/^results\/.+\.mp4$/);
    expect(clip).toMatchObject({ width: 720, height: 1280 });
    expect(clips[0]!.firstFrame.mimeType).toBe("image/png");
    expect([...clips[0]!.firstFrame.bytes]).toEqual([0x89, 0x50, 0x4e, 0x47, 9, 9]);
    // Only a picture of the same idea can be the first frame.
    expect((await json("/api/candidates/reel/clip", "POST", { frameId: clip.id })).status).toBe(404);
    expect((await json("/api/candidates/idea/clip", "POST", { frameId: frame.id })).status).toBe(400);
  });

  it("the browser can save a generated PNG as JPEG, but not over a file that changed", async () => {
    const results: FlowResult[] = (await (await send("/api/results")).json()) as FlowResult[];
    const png: FlowResult | undefined = results.find(({ file }) => file.endsWith(".png"));
    const old: string = png!.file;
    const put = (query: string, type: string): Response | Promise<Response> =>
      send(`/api/results/${png!.id}/media?file=${query}`, {
        method: "PUT",
        body: jpeg,
        headers: { "Content-Type": type },
      });
    expect((await put(encodeURIComponent(old), "text/html")).status).toBe(400);
    expect((await put(encodeURIComponent(old), "video/mp4")).status).toBe(400);
    expect((await put(encodeURIComponent(old), "image/jpeg")).status).toBe(200);
    const after: FlowResult[] = (await (await send("/api/results")).json()) as FlowResult[];
    const file: string = after.find(({ id }) => id === png!.id)!.file;
    expect(file).toMatch(/\.jpg$/);
    expect([...(await rt.media.read(file))]).toEqual([...jpeg]);
    await expect(rt.media.read(old)).rejects.toThrow();
    expect((await put(encodeURIComponent(old), "image/jpeg")).status).toBe(409);
  });

  it("Studio: a chosen preset reaches the AI that writes the brief and is remembered on the idea", async () => {
    const ai: FakeAi = new FakeAi();
    const service: CandidatesService = new CandidatesService({
      candidateRepo: new CandidateRepoImpl(rt.database, "owner"),
      postRepo: new PostRepoImpl(rt.database, "owner"),
      resultRepo: new ResultRepoImpl(rt.database, "owner"),
      mediaStore: new MemoryStore(),
      aiWriter: ai,
      characterProvider: persona,
      postRefresher: { refreshPost: async () => null },
      clock: { now: () => 5 },
      characterRenderService: cont.characterRenderService,
      characterLibraryService: cont.characterLibraryService,
    });
    const updated: Candidate = await service.writePrompt("idea", "beach", { presetId: "starter-joyful" });
    expect(ai.calls[0]).toContain("beach");
    expect(ai.calls[0]).toContain('Style preset "Joyful"');
    expect(ai.calls[0]).toContain("Wardrobe:");
    expect(updated.ideas[0]?.presetId).toBe("starter-joyful");
    // Without a preset the idea carries none.
    expect((await service.writePrompt("idea", "")).ideas[0]?.presetId).toBeUndefined();
  });

  it("says so when no image model is connected", async () => {
    const config: ReturnType<typeof testConfig> = testConfig(mkdtempSync(join(tmpdir(), "aip-persona-off-")));
    const off: Runtime = { ...(await localRuntime(config, ":memory:")), characterRefStore: null };
    const container: Container = testContainer(config, off);
    expect(await container.characterRenderService.enabled()).toBe(false);
    await expect(container.characterRenderService.render({ scene: "x" })).rejects.toThrow(
      /Connect a provider in Settings/,
    );
  });
});
