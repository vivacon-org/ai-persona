import type { Hono } from "hono";
import { DomainError } from "@/modules/shared/domain/valueobject/domain-error";
import { MAX_UPLOAD_BYTES, UPLOAD_TYPES } from "@/modules/shared/domain/valueobject/media-item";
import type { JsonObject, JsonValue } from "@/modules/shared/domain/valueobject/json-value";
import { parseBody } from "@/modules/shared/infra/http/request-body";
import {
  expectNullableString,
  expectOptionalNumber,
  expectStringOrUndefined,
} from "@/modules/shared/infra/http/request-validators";
import type { CharacterMedia } from "./domain/entity/character-media";
import type { StylePreset } from "./domain/entity/style-preset";
import type { CharacterLibraryService } from "./domain/service/character-library";
import type { CharacterRenderService } from "./domain/service/character-render";
import type { GeneratedImage } from "./domain/valueobject/image-gen";
import { CHARACTER_LIMITS } from "./domain/valueobject/character-limits";
import type { RenderRequest } from "./domain/valueobject/render-request";
import type { StylePresetInput } from "./domain/valueobject/style-preset-input";

export type CharacterRoutesDeps = {
  characterLibraryService: CharacterLibraryService;
  characterRenderService: CharacterRenderService;
};

type MediaPatch = { note?: string; reference?: boolean };

const PRESET_FIELDS: readonly ["name", "emoji", "mood", "wardrobe", "setting", "camera"] = [
  "name",
  "emoji",
  "mood",
  "wardrobe",
  "setting",
  "camera",
] as const;

function presetInput(data: JsonObject): StylePresetInput {
  const out: StylePresetInput = {};
  for (const key of PRESET_FIELDS) {
    const value: string | undefined = expectStringOrUndefined(data, key);
    if (value !== undefined) out[key] = value;
  }
  return out;
}

function mediaPatch(data: JsonObject): MediaPatch {
  const note: string | undefined = expectStringOrUndefined(data, "note");
  const reference: JsonValue | undefined = data.reference;
  if (reference !== undefined && typeof reference !== "boolean") {
    throw new DomainError("reference must be a boolean.", "invalid");
  }
  return { ...(note !== undefined ? { note } : {}), ...(reference !== undefined ? { reference } : {}) };
}

function renderRequest(data: JsonObject): RenderRequest {
  const direction: string | undefined = expectStringOrUndefined(data, "direction");
  const width: number | undefined = expectOptionalNumber(data, "width");
  const height: number | undefined = expectOptionalNumber(data, "height");
  return {
    scene: expectStringOrUndefined(data, "scene") ?? "",
    presetId: expectNullableString(data, "presetId") ?? null,
    snapshot: true,
    ...(direction !== undefined ? { direction } : {}),
    ...(width !== undefined ? { width } : {}),
    ...(height !== undefined ? { height } : {}),
  };
}

/** Persona tab: the character's gallery and reference images, style presets, and free image generation. */
export function characterRoutes(app: Hono, container: CharacterRoutesDeps): void {
  // Everything the Persona tab and the Studio pickers show, in one read.
  app.get("/api/persona/library", async (ctx) => {
    const [media, presets, references]: [CharacterMedia[], StylePreset[], number] = await Promise.all([
      container.characterLibraryService.listMedia(),
      container.characterLibraryService.listPresets(),
      container.characterLibraryService.referenceCount(),
    ]);
    return ctx.json({
      media,
      presets,
      generation: { enabled: await container.characterRenderService.enabled(), references },
      limits: {
        media: CHARACTER_LIMITS.media,
        references: CHARACTER_LIMITS.references,
        presets: CHARACTER_LIMITS.presets,
      },
    });
  });

  // One picture per request, as raw bytes (like Flow results): no form to parse on the Worker.
  app.post("/api/persona/media", async (ctx) => {
    const type: string = (ctx.req.header("content-type") ?? "").split(";")[0]?.trim().toLowerCase() ?? "";
    const ext: string | undefined = UPLOAD_TYPES[type];
    if (!ext || ext === "mp4" || ext === "mov")
      throw new DomainError("The Persona gallery takes images only: PNG, JPG or WEBP");
    if (Number(ctx.req.header("content-length")) > MAX_UPLOAD_BYTES)
      return ctx.json({ error: "The file is over 25 MB" }, 413);
    const bytes: Uint8Array<ArrayBuffer> = new Uint8Array(await ctx.req.arrayBuffer());
    const [width = 0, height = 0]: [number, number] = [Number(ctx.req.query("w")), Number(ctx.req.query("h"))];
    return ctx.json(
      await container.characterLibraryService.addMedia(bytes, ext, {
        ...(width > 0 && height > 0 ? { width, height } : {}),
        note: ctx.req.query("note") ?? "",
      }),
    );
  });
  app.patch("/api/persona/media/:id", async (ctx) =>
    ctx.json(
      await container.characterLibraryService.updateMedia(ctx.req.param("id"), await parseBody(ctx, mediaPatch)),
    ),
  );
  app.delete("/api/persona/media/:id", async (ctx) => {
    await container.characterLibraryService.removeMedia(ctx.req.param("id"));
    return ctx.json({ ok: true });
  });

  app.post("/api/persona/presets", async (ctx) =>
    ctx.json(await container.characterLibraryService.savePreset(await parseBody(ctx, presetInput))),
  );
  app.put("/api/persona/presets/:id", async (ctx) =>
    ctx.json(
      await container.characterLibraryService.savePreset(await parseBody(ctx, presetInput), ctx.req.param("id")),
    ),
  );
  app.delete("/api/persona/presets/:id", async (ctx) => {
    await container.characterLibraryService.removePreset(ctx.req.param("id"));
    return ctx.json({ ok: true });
  });

  // A free idea, straight to the image model. The picture goes back as bytes and is not stored:
  // the owner keeps it by adding it to the gallery.
  app.post("/api/persona/render", async (ctx) => {
    const request: RenderRequest = await parseBody(ctx, renderRequest);
    const image: GeneratedImage = await container.characterRenderService.render(request);
    return new Response(new Uint8Array(image.bytes), {
      headers: { "Content-Type": image.mimeType, "Cache-Control": "no-store" },
    });
  });
}
