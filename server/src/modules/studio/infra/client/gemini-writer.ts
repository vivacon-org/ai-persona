import type { GeminiClient } from "@/modules/shared/infra/client/model/gemini-client";
import type { SchemaNode } from "@/modules/shared/infra/client/model/schema-node";
import type { AiWriter } from "@/modules/studio/domain/port/ai-writer";
import type { Brief, PromptKind } from "@/modules/studio/domain/valueobject/brief";
import type { BriefJson } from "./model/brief-json";
import type { DraftJson } from "./model/draft-json";

const str: SchemaNode = { type: "STRING" };
const list: SchemaNode = { type: "ARRAY", items: str };
const object: (props: Record<string, SchemaNode>) => SchemaNode = (props: Record<string, SchemaNode>): SchemaNode => ({
  type: "OBJECT",
  properties: props,
  required: Object.keys(props),
});

const POST_RULES: "- caption: 1-3 short lines, natural and warm, max 300 characters, up to 3 emojis, no hashtags inside.\n- hashtags: 8-15 relevant hashtags without the # sign, mix of popular and niche, no brand or real person names.\n- alt_text: one plain sentence describing the photo for people who cannot see it." = `- caption: 1-3 short lines, natural and warm, max 300 characters, up to 3 emojis, no hashtags inside.
- hashtags: 8-15 relevant hashtags without the # sign, mix of popular and niche, no brand or real person names.
- alt_text: one plain sentence describing the photo for people who cannot see it.`;

const VIDEO_KEYS: readonly ["action", "camera_move", "sound"] = ["action", "camera_move", "sound"] as const;

const toDraft: (json: DraftJson) => { caption: string; hashtags: string[]; altText: string } = (json: DraftJson) => ({
  caption: String(json.caption ?? ""),
  hashtags: (Array.isArray(json.hashtags) ? json.hashtags : []).map((tag) => String(tag).replace(/^#/, "")),
  altText: String(json.alt_text ?? ""),
});

function sharedRules(media: "photo" | "video", shotHint: string, extraRules = ""): string {
  return `Rules:
- Describe pose, outfit, setting, lighting, camera (angle, distance, framing) and mood.
- outfit: write it like a fashion catalog line: garment type, cut, fit, length, neckline, fabric, color, and the place it is
  normally worn (for example "black ribbed square-neck mini dress, stretch knit, for a night out" or "white triangle bikini
  top and high-cut bottoms, at the pool"). No brand logos. Never use vague or loaded words such as "sexy", "hot",
  "seductive", "revealing", "skimpy" or "barely there": the cut and fit already show the look.
- The new ${media} must look like a real person's phone ${media}, not AI-made or a professional shoot:
  - shot: ${shotHint}.
  - moment: a small candid action she is in the middle of (laughing at something off-camera, fixing her glasses,
    glancing back while walking, tucking hair behind her ear). Avoid a stiff smile straight into the lens.
  - setting: a real everyday place with lived-in details (Malta streets, cafes, her bedroom), not a staged showroom.
  - lighting: plain natural light with a direction (window light, late-afternoon sun, overcast), never studio light.
  - camera: phone framing (eye level, slightly high, a bit off-center). Never lens names, "bokeh", "cinematic",
    "photorealistic", "8k", "perfect" or "stunning".${extraRules}
- Never describe the face, identity, name, tattoos, birthmarks or anything that identifies the person in the reference.
  The new ${media} must not look like that person.
- Actively lean into a sexy, alluring, flattering, and body-confident look (fitted silhouettes, low-cut necklines, short hems,
  crop tops, cutouts, or swimwear when it fits the setting).
  Stay within Instagram's rules: no nudity, no see-through private parts.
- IMPORTANT: No watermarks anywhere in the ${media}
Also write the post for the new ${media}, in the persona's voice (do not copy the original caption):
${POST_RULES}`;
}

function imageSystemPrompt(): string {
  return `You are the creative director of an Instagram account for a fictional, adult, AI-generated woman (the persona).
You get a reference post. Extract only the reusable idea, so a new and original photo of the persona can be made.
${sharedRules("photo", "who took it (selfie at arm's length, a friend's iphone 18, mirror selfie, phone on a timer)")}`;
}

function videoSystemPrompt(frameCount: number): string {
  const intro: string =
    frameCount > 1
      ? `You get a reference Reel (a short video) shown as ${frameCount} evenly spaced frames from start to finish. Extract only the reusable idea, so a new and original short video (about 10 seconds, vertical 9:16, one continuous shot) of the persona can be made.`
      : "You get a reference Reel (a short video); the attached picture is only its cover frame. Extract only the reusable idea, so a new and original short video (about 10 seconds, vertical 9:16, one continuous shot) of the persona can be made.";
  const videoRules: string = `
  - action: a second-by-second timeline covering the full ~10-second clip from start to end in timestamped beats
    (for example "00:00-00:03: walks toward the camera along the terrace; 00:03-00:06: pauses, tucks her hair behind her ear and glances over her shoulder; 00:06-00:10: turns back and smiles softly at the camera"). Keep it one smooth, continuous shot with no cuts or scene changes.
  - camera_move: how the phone moves (handheld following her, slow turn, steady on a ledge). Never "drone", "dolly",
    "crane", "cinematic" or "slow motion".
  - sound: music and/or natural ambient sound that fits the mood and context of the scene; she can also sing along or speak if it fits the moment.`;
  return `You are the creative director of an Instagram account for a fictional, adult, AI-generated woman (the persona).
${intro}
${sharedRules("video", "who is filming (selfie at arm's length, a friend's phone, mirror selfie, phone on a timer or propped on a ledge)", videoRules)}`;
}

export class GeminiWriter implements AiWriter {
  constructor(
    private geminiClient: GeminiClient,
    private models: string[],
  ) {}

  async brief(image: Uint8Array | Uint8Array[] | null, note: string, persona: string, kind: PromptKind = "image") {
    const images: Uint8Array<ArrayBufferLike>[] = !image ? [] : Array.isArray(image) ? image : [image];
    const video: boolean = kind === "video";
    const system: string = video ? videoSystemPrompt(images.length) : imageSystemPrompt();
    const attachmentNote: string =
      images.length === 0
        ? "No image."
        : video && images.length > 1
          ? `${images.length} sequential frames from the reference Reel are attached (from start to finish).`
          : "The reference image is attached.";
    const text: string = `Persona profile:\n${persona || "(not filled in)"}\n\nNotes:\n${note || "(none)"}\n${attachmentNote}`;
    const keys:
      | readonly ["shot", "moment", "pose", "outfit", "setting", "lighting", "camera", "mood", ...never[]]
      | readonly [
          "shot",
          "moment",
          "pose",
          "outfit",
          "setting",
          "lighting",
          "camera",
          "mood",
          "action",
          "camera_move",
          "sound",
        ] = [
      "shot",
      "moment",
      "pose",
      "outfit",
      "setting",
      "lighting",
      "camera",
      "mood",
      ...(video ? VIDEO_KEYS : []),
    ] as const;
    const json: BriefJson = await this.geminiClient.json<BriefJson>(
      this.models,
      system,
      text,
      images,
      object({ ...Object.fromEntries(keys.map((key) => [key, str])), caption: str, hashtags: list, alt_text: str }),
      0.8,
    );
    for (const key of keys) if (typeof json[key] !== "string" || !json[key]) throw new Error(`AI brief misses ${key}`);
    const brief: Brief = {
      pose: String(json.pose ?? ""),
      outfit: String(json.outfit ?? ""),
      setting: String(json.setting ?? ""),
      lighting: String(json.lighting ?? ""),
      camera: String(json.camera ?? ""),
      mood: String(json.mood ?? ""),
      ...(json.shot !== undefined ? { shot: json.shot } : {}),
      ...(json.moment !== undefined ? { moment: json.moment } : {}),
      ...(video
        ? {
            ...(json.action !== undefined ? { action: json.action } : {}),
            ...(json.camera_move !== undefined ? { cameraMove: json.camera_move } : {}),
            ...(json.sound !== undefined ? { sound: json.sound } : {}),
          }
        : {}),
    };
    return { brief, draft: toDraft(json) };
  }

  async caption(brief: Brief | null, note: string, persona: string) {
    const system: string = `You write Instagram posts for a fictional, adult, AI-generated influencer (the persona), in her voice.
${POST_RULES}`;
    const scene: string = brief
      ? Object.entries(brief)
          .map(([key, value]) => `${key}: ${value}`)
          .join("\n")
      : "(no brief)";
    const json: DraftJson = await this.geminiClient.json<DraftJson>(
      this.models,
      system,
      `Persona profile:\n${persona}\n\nPhoto:\n${scene}\n\nOwner note: ${note || "(none)"}`,
      [],
      object({ caption: str, hashtags: list, alt_text: str }),
      0.9,
    );
    return toDraft(json);
  }
}
