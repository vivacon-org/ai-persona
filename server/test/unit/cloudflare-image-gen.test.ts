import { describe, expect, it } from "vitest";
import { buildRenderPrompt, presetNote, type StylePreset } from "@/modules/character";
import type { CloudflareAiBinding } from "@/modules/shared/infra/client/model/cloudflare-ai-binding";
import { CloudflareImageGenerator } from "@/plugins/cloudflare/cloudflare-image-generator";

const cozy: StylePreset = {
  id: "p1",
  name: "Cozy",
  emoji: "☕",
  mood: "soft and warm.",
  wardrobe: "oversized knitwear",
  setting: "",
  camera: "warm lamp light",
  createdAt: 1,
};

describe("Cloudflare image generation", () => {
  it("builds the prompt from the references, her look, the style preset and the scene", () => {
    const prompt: string = buildRenderPrompt({
      scene: "Pose: leaning on a cafe railing",
      character: "Name: Celine\nAge: 25, Mediterranean",
      preset: cozy,
      direction: "hair up",
      referenceCount: 3,
    });
    expect(prompt).toContain("input_image_0 to input_image_2");
    expect(prompt).toContain("Name: Celine");
    expect(prompt).toContain('Style "Cozy"');
    expect(prompt).toContain("Mood: soft and warm.");
    expect(prompt).not.toContain("Setting:"); // an empty preset field is left out
    expect(prompt).toContain("Pose: leaning on a cafe railing");
    expect(prompt).toContain("Extra direction: hair up");
    // Who she is comes first, the scene after the style.
    expect(prompt.indexOf("Character description")).toBeLessThan(prompt.indexOf('Style "Cozy"'));
    expect(prompt.indexOf('Style "Cozy"')).toBeLessThan(prompt.indexOf("Scene & photo instructions"));
  });

  it("names one reference image alone, and returns the plain scene when there is nothing else", () => {
    expect(buildRenderPrompt({ scene: "x", character: "", referenceCount: 1 })).toContain("(input_image_0)");
    expect(buildRenderPrompt({ scene: "  Pose: sitting  ", character: "   " })).toBe("Pose: sitting");
  });

  it("adds the everyday phone-photo look to a free idea", () => {
    expect(buildRenderPrompt({ scene: "ramen bar at night", character: "", snapshot: true })).toContain("phone photo");
  });

  it("writes a preset as a note for the AI that writes the brief", () => {
    const note: string = presetNote(cozy);
    expect(note).toContain('Style preset "Cozy"');
    expect(note).toContain("Wardrobe: oversized knitwear.");
  });

  it("sends prompt, size, and up to 4 reference images through Worker AI binding", async () => {
    let seenModel: string = "";
    let seenContentType: string = "";
    const pngBytes: Uint8Array = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    const b64: string = Buffer.from(pngBytes).toString("base64");
    const binding: CloudflareAiBinding = {
      run: async (model, input) => {
        seenModel = model;
        seenContentType = input.multipart.contentType;
        return { image: b64 };
      },
    };
    const generator: CloudflareImageGenerator = new CloudflareImageGenerator({ binding });
    const out: Awaited<ReturnType<CloudflareImageGenerator["generate"]>> = await generator.generate({
      prompt: "test prompt",
      width: 1080,
      height: 1350,
      references: [
        { bytes: pngBytes, mimeType: "image/png", name: "ref0.png" },
        { bytes: pngBytes, mimeType: "image/png", name: "ref1.png" },
      ],
    });
    expect(seenModel).toBe("@cf/black-forest-labs/flux-2-klein-4b");
    expect(seenContentType).toContain("multipart/form-data");
    expect(out.mimeType).toBe("image/png");
    expect(out.width).toBe(1080);
    expect(out.height).toBe(1350);
    expect(out.bytes).toEqual(pngBytes);
  });
});
