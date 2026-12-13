import { QuotaExhausted } from "../domain/quota-exhausted";
import type { RateLimiter } from "./rate-limiter";

export interface SchemaNode {
  type: "STRING" | "ARRAY" | "OBJECT";
  items?: SchemaNode;
  properties?: Record<string, SchemaNode>;
  required?: string[];
}

interface GeminiResponse {
  error?: { message?: string; details?: { retryDelay?: string }[] };
  candidates?: { content?: { parts?: { text?: string }[] }; finishReason?: string }[];
  promptFeedback?: { blockReason?: string };
}

type Fetch = typeof fetch;

const DEFAULT_GEMINI_BASE = "https://generativelanguage.googleapis.com";

export class GeminiClient {
  constructor(
    private apiKey: string,
    private limiter: RateLimiter,
    private http: Fetch = ((input, init) => fetch(input, init)) as Fetch, // wrapped: Workers reject a detached fetch
    private baseUrl: string = DEFAULT_GEMINI_BASE,
    private gatewayToken?: string,
  ) {}

  private url(path: string): string {
    return `${(this.baseUrl || DEFAULT_GEMINI_BASE).replace(/\/$/, "")}${path}`;
  }

  private headers(extra: Record<string, string> = {}): Record<string, string> {
    return {
      "x-goog-api-key": this.apiKey,
      ...(this.gatewayToken ? { "cf-aig-authorization": `Bearer ${this.gatewayToken}` } : {}),
      ...extra,
    };
  }

  get configured(): boolean {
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
  async json<T>(models: string[], system: string, text: string, images: Uint8Array[], schema: SchemaNode, temperature: number): Promise<T> {
    if (!this.apiKey) throw new Error("GEMINI_API_KEY is empty (.env on the Mac, wrangler secret on Cloudflare)");
    let last: Error | null = null;
    for (const model of models) {
      try {
        return await this.once<T>(model, system, text, images, schema, temperature);
      } catch (e) {
        if (!(e instanceof QuotaExhausted)) throw e;
        last = e;
      }
    }
    throw last ?? new Error("No Gemini model configured");
  }

  private async once<T>(model: string, system: string, text: string, images: Uint8Array[], schema: SchemaNode, temperature: number): Promise<T> {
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
      if (!cand?.content) throw new Error(`Gemini ${model} gave no answer (${json.promptFeedback?.blockReason ?? cand?.finishReason ?? "unrecognized"})`);
      const out = (cand.content.parts ?? []).map((p) => p.text ?? "").join("");
      try {
        return JSON.parse(out) as T;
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
