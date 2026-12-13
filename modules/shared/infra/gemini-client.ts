import { QuotaExhausted } from "../domain/errors";
import type { SqliteCallLog } from "./sqlite";

interface GeminiResponse {
  error?: { message?: string; details?: { retryDelay?: string }[] };
  candidates?: { content?: { parts?: { text?: string }[] }; finishReason?: string }[];
  promptFeedback?: { blockReason?: string };
}
type Fetch = typeof fetch;
type Schema = Record<string, unknown>;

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
  async json(models: string[], system: string, text: string, images: Uint8Array[], schema: Schema, temperature: number): Promise<Record<string, unknown>> {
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

  private async once(model: string, system: string, text: string, images: Uint8Array[], schema: Schema, temperature: number): Promise<Record<string, unknown>> {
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
      const json = (await res.json().catch(() => ({}))) as GeminiResponse;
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
      const out = (cand.content.parts ?? []).map((p) => p.text ?? "").join("");
      try {
        return JSON.parse(out);
      } catch {
        throw new Error(`Gemini ${model} did not return JSON`);
      }
    }
    throw new QuotaExhausted(`${model}: still rate limited after retries`);
  }
}

function retrySeconds(json: GeminiResponse): number | null {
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
