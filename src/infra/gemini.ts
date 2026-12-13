import { QuotaExhausted, type Brief, type PromptKind } from "../domain/model";
import type { AiWriter } from "../domain/ports";
import type { SqliteCallLog } from "./sqlite";

type Json = Record<string, any>;
type Fetch = typeof fetch;
type Schema = Json;

const MINUTE = 60_000;

/** Start of the current day in Pacific time, when Google resets daily quotas. */
export function pacificDayStart(now: number): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Los_Angeles", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit",
    second: "2-digit", hourCycle: "h23",
  }).formatToParts(new Date(now));
  const get = (t: string) => Number(parts.find((p) => p.type === t)!.value);
  const elapsed = ((get("hour") * 60 + get("minute")) * 60 + get("second")) * 1000 + (now % 1000);
  return now - elapsed;
}

/** Per-model limits: waits when the per-minute limit is reached, stops when the daily one is. */
export class RateLimiter {
  constructor(
    private log: SqliteCallLog,
    private limits: Record<string, { rpm: number; rpd: number }>,
    private now: () => number = Date.now,
    private sleep: (ms: number) => Promise<void> = (ms) => new Promise((r) => setTimeout(r, ms)),
  ) {}

  async acquire(model: string) {
    const limit = this.limits[model];
    if (limit) {
      if ((await this.log.count(model, pacificDayStart(this.now()))) >= limit.rpd) {
        throw new QuotaExhausted(`${model}: ${limit.rpd} requests used today (resets at midnight Pacific)`);
      }
      while ((await this.log.count(model, this.now() - MINUTE)) >= limit.rpm) {
        const oldest = (await this.log.oldestSince(model, this.now() - MINUTE)) ?? this.now();
        await this.sleep(Math.max(1000, oldest + MINUTE - this.now() + 250));
      }
    }
    await this.log.add(model, this.now());
  }

  async usedToday(model: string) {
    return this.log.count(model, pacificDayStart(this.now()));
  }
}

const DEFAULT_GEMINI_BASE = "https://generativelanguage.googleapis.com";

export class GeminiClient {
  constructor(
    private apiKey: string,
    private limiter: RateLimiter,
    private http: Fetch = ((input, init) => fetch(input, init)) as Fetch, // wrapped: Workers reject a detached fetch
    private baseUrl: string = DEFAULT_GEMINI_BASE,
    private gatewayToken?: string,
  ) {}

  private url(path: string) {
    return `${(this.baseUrl || DEFAULT_GEMINI_BASE).replace(/\/$/, "")}${path}`;
  }

  private headers(extra: Record<string, string> = {}): Record<string, string> {
    return {
      "x-goog-api-key": this.apiKey,
      ...(this.gatewayToken ? { "cf-aig-authorization": `Bearer ${this.gatewayToken}` } : {}),
      ...extra,
    };
  }

  get configured() {
    return !!this.apiKey;
  }

  /** Text models this key can use (free call). Sorted by name. */
  async listModels(): Promise<string[]> {
    if (!this.apiKey) return [];
    const res = await this.http(this.url("/v1beta/models?pageSize=200"), { headers: this.headers() });
    if (!res.ok) throw new Error(`Gemini models: HTTP ${res.status}`);
    const body = (await res.json()) as { models?: { name: string; supportedGenerationMethods?: string[] }[] };
    return (body.models ?? [])
      .filter((m) => m.supportedGenerationMethods?.includes("generateContent"))
      .map((m) => m.name.replace(/^models\//, ""))
      .filter((n) => n.startsWith("gemini-") && !/image|tts|audio|embedding|live|computer-use|robotics|transcribe|nano-banana|customtools/.test(n))
      .sort();
  }

  /** Free check that the key works: lists one model. */
  async check(): Promise<string> {
    if (!this.apiKey) throw new Error("No key set");
    const res = await this.http(this.url("/v1beta/models?pageSize=1"), { headers: this.headers() });
    if (!res.ok) {
      const body = (await res.json().catch(() => ({}))) as { error?: { message?: string } };
      throw new Error(body.error?.message ?? `HTTP ${res.status}`);
    }
    return "Key works";
  }

  /** Asks the models in order; moves to the next one when a model's quota is used up. */
  async json(models: string[], system: string, text: string, images: Uint8Array[], schema: Schema, temperature: number): Promise<Json> {
    if (!this.apiKey) throw new Error("GEMINI_API_KEY is empty (.env on the Mac, wrangler secret on Cloudflare)");
    let last: Error | null = null;
    for (const model of models) {
      try {
        return await this.once(model, system, text, images, schema, temperature);
      } catch (e) {
        if (!(e instanceof QuotaExhausted)) throw e;
        last = e;
      }
    }
    throw last ?? new Error("No Gemini model configured");
  }

  private async once(model: string, system: string, text: string, images: Uint8Array[], schema: Schema, temperature: number): Promise<Json> {
    for (let attempt = 0; attempt < 3; attempt++) {
      await this.limiter.acquire(model);
      const res = await this.http(this.url(`/v1beta/models/${model}:generateContent`), {
        method: "POST",
        headers: this.headers({ "Content-Type": "application/json" }),
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: system }] },
          contents: [{ role: "user", parts: [{ text }, ...images.map((b) => ({ inline_data: { mime_type: sniff(b), data: base64(b) } }))] }],
          generationConfig: { responseMimeType: "application/json", responseSchema: schema, temperature },
        }),
      });
      const json = (await res.json().catch(() => ({}))) as Json;
      if (res.status === 429) {
        const retry = retrySeconds(json);
        if (retry === null || retry > 120 || /PerDay/i.test(JSON.stringify(json))) {
          throw new QuotaExhausted(`${model}: ${json.error?.message?.split("\n")[0] ?? "quota used up"}`);
        }
        await new Promise((r) => setTimeout(r, retry * 1000));
        continue;
      }
      if (!res.ok) throw new Error(`Gemini ${model} HTTP ${res.status}: ${json.error?.message ?? ""}`);
      const cand = json.candidates?.[0];
      if (!cand?.content) throw new Error(`Gemini ${model} gave no answer (${json.promptFeedback?.blockReason ?? cand?.finishReason ?? "unknown"})`);
      const out = (cand.content.parts ?? []).map((p: Json) => p.text ?? "").join("");
      try {
        return JSON.parse(out);
      } catch {
        throw new Error(`Gemini ${model} did not return JSON`);
      }
    }
    throw new QuotaExhausted(`${model}: still rate limited after retries`);
  }
}

function retrySeconds(json: Json): number | null {
  for (const d of json.error?.details ?? []) {
    const m = String(d.retryDelay ?? "").match(/^([\d.]+)s$/);
    if (m) return Number(m[1]);
  }
  const m = String(json.error?.message ?? "").match(/retry in ([\d.]+)s/i);
  return m ? Number(m[1]) : null;
}

/** Works on Node and Cloudflare Workers (no Buffer there). */
export function base64(b: Uint8Array): string {
  let s = "";
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
  return btoa(s);
}

function sniff(b: Uint8Array): string {
  if (b[0] === 0x89 && b[1] === 0x50) return "image/png";
  if (b[0] === 0x52 && b[1] === 0x49) return "image/webp";
  return "image/jpeg";
}

const str = { type: "STRING" };
const list = { type: "ARRAY", items: str };
const object = (props: Record<string, Json>) => ({ type: "OBJECT", properties: props, required: Object.keys(props) });

const POST_RULES = `- caption: 1-3 short lines, natural and warm, max 300 characters, up to 3 emojis, no hashtags inside.
- hashtags: 8-15 relevant hashtags without the # sign, mix of popular and niche, no brand or real person names.
- alt_text: one plain sentence describing the photo for people who cannot see it.`;

const VIDEO_KEYS = ["action", "camera_move", "sound"];

const toDraft = (json: Json) => ({
  caption: String(json.caption ?? ""),
  hashtags: (json.hashtags ?? []).map((h: string) => String(h).replace(/^#/, "")),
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
  const intro = frameCount > 1
    ? `You get a reference Reel (a short video) shown as ${frameCount} evenly spaced frames from start to finish. Extract only the reusable idea, so a new and original short video (about 10 seconds, vertical 9:16, one continuous shot) of the persona can be made.`
    : "You get a reference Reel (a short video); the attached picture is only its cover frame. Extract only the reusable idea, so a new and original short video (about 10 seconds, vertical 9:16, one continuous shot) of the persona can be made.";
  const videoRules = `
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
  constructor(private client: GeminiClient, private models: string[]) {}

  async brief(image: Uint8Array | Uint8Array[] | null, note: string, persona: string, kind: PromptKind = "image") {
    const images = !image ? [] : Array.isArray(image) ? image : [image];
    const video = kind === "video";
    const system = video ? videoSystemPrompt(images.length) : imageSystemPrompt();
    const attachmentNote = images.length === 0
      ? "No image."
      : video && images.length > 1
        ? `${images.length} sequential frames from the reference Reel are attached (from start to finish).`
        : "The reference image is attached.";
    const text = `Persona profile:\n${persona || "(not filled in)"}\n\nNotes:\n${note || "(none)"}\n${attachmentNote}`;
    const keys = ["shot", "moment", "pose", "outfit", "setting", "lighting", "camera", "mood", ...(video ? VIDEO_KEYS : [])];
    const json = await this.client.json(this.models, system, text, images,
      object({ ...Object.fromEntries(keys.map((k) => [k, str])), caption: str, hashtags: list, alt_text: str }), 0.8);
    for (const k of keys) if (typeof json[k] !== "string" || !json[k]) throw new Error(`AI brief misses ${k}`);
    // camera_move (the AI's name) is cameraMove in the brief
    const brief = Object.fromEntries(keys.map((k) => [k === "camera_move" ? "cameraMove" : k, json[k]])) as unknown as Brief;
    return { brief, draft: toDraft(json) };
  }

  async caption(brief: Brief | null, note: string, persona: string) {
    const system = `You write Instagram posts for a fictional, adult, AI-generated influencer (the persona), in her voice.
${POST_RULES}`;
    const scene = brief ? Object.entries(brief).map(([k, v]) => `${k}: ${v}`).join("\n") : "(no brief)";
    const json = await this.client.json(this.models, system,
      `Persona profile:\n${persona}\n\nPhoto:\n${scene}\n\nOwner note: ${note || "(none)"}`, [],
      object({ caption: str, hashtags: list, alt_text: str }), 0.9);
    return toDraft(json);
  }

}

/** Gemini's model list, read at most once an hour. Empty when it cannot be read (no key, network). */
export class ModelCatalog {
  private cache: { at: number; list: string[] } | null = null;
  constructor(private client: GeminiClient, private now: () => number = Date.now) {}
  async list(): Promise<string[]> {
    if (this.cache && this.now() - this.cache.at < 3_600_000) return this.cache.list;
    try {
      this.cache = { at: this.now(), list: await this.client.listModels() };
      return this.cache.list;
    } catch {
      this.cache = null;
      return [];
    }
  }
}
