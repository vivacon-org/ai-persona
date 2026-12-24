import { QuotaExhausted } from "@/modules/shared/domain/valueobject/quota-exhausted";
import type { GeminiClient } from "./gemini-client";
import { GeminiVideoFiles, videoPart } from "./gemini-video-files";
import type { GeminiFile } from "./model/gemini-file";
import type { GeminiResponse } from "./model/gemini-response";
import type { QuotaLimiter } from "@/modules/shared/infra/client/model/quota-limiter";
import type { SchemaNode } from "@/modules/shared/domain/valueobject/schema-node";

type Fetch = typeof fetch;

const DEFAULT_GEMINI_BASE = "https://generativelanguage.googleapis.com";

export class GeminiClientImpl implements GeminiClient {
  constructor(
    private apiKey: string,
    private quotaLimiter: QuotaLimiter,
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
    const response: Response = await this.http(this.url("/v1beta/models?pageSize=200"), { headers: this.headers() });
    if (!response.ok) throw new Error(`Gemini models: HTTP ${response.status}`);
    const body: { models?: { name: string; supportedGenerationMethods?: string[] }[] } = (await response.json()) as {
      models?: { name: string; supportedGenerationMethods?: string[] }[];
    };
    return (body.models ?? [])
      .filter((modelInfo) => modelInfo.supportedGenerationMethods?.includes("generateContent"))
      .map((modelInfo) => modelInfo.name.replace(/^models\//, ""))
      .filter(
        (modelName) =>
          modelName.startsWith("gemini-") &&
          !/image|tts|audio|embedding|live|computer-use|robotics|transcribe|nano-banana|customtools/.test(modelName),
      )
      .sort();
  }

  /** Free check that the key works: lists one model. */
  async check(): Promise<string> {
    if (!this.apiKey) throw new Error("No key set");
    const response: Response = await this.http(this.url("/v1beta/models?pageSize=1"), { headers: this.headers() });
    if (!response.ok) {
      const body: { error?: { message?: string } } = (await response.json().catch(() => ({}))) as {
        error?: { message?: string };
      };
      throw new Error(body.error?.message ?? `HTTP ${response.status}`);
    }
    return "Key works";
  }

  /** Asks the models in order; moves to the next one when a model's quota is used up. */
  async json<T>(
    models: string[],
    system: string,
    text: string,
    images: Uint8Array[],
    schema: SchemaNode,
    temperature: number,
    video?: Uint8Array,
  ): Promise<T> {
    if (!this.apiKey) throw new Error("Gemini API key is not set: add it in Settings → Connections");
    const videoFiles: GeminiVideoFiles = new GeminiVideoFiles(this.apiKey, this.http);
    const file: GeminiFile | null = video ? await videoFiles.upload(video) : null;
    const media: Record<string, unknown>[] = [
      ...images.map((bytes) => ({ inline_data: { mime_type: sniff(bytes), data: base64(bytes) } })),
      ...(file ? [videoPart(file)] : []),
    ];
    let last: Error | null = null;
    try {
      for (const model of models) {
        try {
          return await this.once<T>(model, system, text, media, schema, temperature);
        } catch (error) {
          if (!(error instanceof QuotaExhausted)) throw error;
          last = error;
        }
      }
    } finally {
      if (file) await videoFiles.remove(file);
    }
    throw last ?? new Error("No Gemini model configured");
  }

  private async once<T>(
    model: string,
    system: string,
    text: string,
    media: Record<string, unknown>[],
    schema: SchemaNode,
    temperature: number,
  ): Promise<T> {
    for (let attempt: number = 0; attempt < 3; attempt++) {
      await this.quotaLimiter.acquire(model);
      const response: Response = await this.http(this.url(`/v1beta/models/${model}:generateContent`), {
        method: "POST",
        headers: this.headers({ "Content-Type": "application/json" }),
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: system }] },
          contents: [
            {
              role: "user",
              parts: [{ text }, ...media],
            },
          ],
          generationConfig: { responseMimeType: "application/json", responseSchema: schema, temperature },
        }),
      });
      const json: GeminiResponse = (await response.json().catch(() => ({}))) as GeminiResponse;
      if (response.status === 429) {
        const retry: number | null = retrySeconds(json);
        if (retry === null || retry > 120 || /PerDay/i.test(JSON.stringify(json))) {
          throw new QuotaExhausted(`${model}: ${json.error?.message?.split("\n")[0] ?? "quota used up"}`);
        }
        await new Promise((resolve) => setTimeout(resolve, retry * 1000));
        continue;
      }
      if (!response.ok) throw new Error(`Gemini ${model} HTTP ${response.status}: ${json.error?.message ?? ""}`);
      const candidate: { content?: { parts?: { text?: string }[] }; finishReason?: string } | undefined =
        json.candidates?.[0];
      if (!candidate?.content)
        throw new Error(
          `Gemini ${model} gave no answer (${json.promptFeedback?.blockReason ?? candidate?.finishReason ?? "unrecognized"})`,
        );
      const outputText: string = (candidate.content.parts ?? []).map((part) => part.text ?? "").join("");
      try {
        return JSON.parse(outputText) as T;
      } catch {
        throw new Error(`Gemini ${model} did not return JSON`);
      }
    }
    throw new QuotaExhausted(`${model}: still rate limited after retries`);
  }
}

function retrySeconds(json: GeminiResponse): number | null {
  for (const detail of json.error?.details ?? []) {
    const match: RegExpMatchArray | null = String(detail.retryDelay ?? "").match(/^([\d.]+)s$/);
    if (match) return Number(match[1]);
  }
  const match: RegExpMatchArray | null = String(json.error?.message ?? "").match(/retry in ([\d.]+)s/i);
  return match ? Number(match[1]) : null;
}

/** Works on Node and Cloudflare Workers (no Buffer there). */
export function base64(bytes: Uint8Array): string {
  let binaryString: string = "";
  for (let i: number = 0; i < bytes.length; i += 0x8000)
    binaryString += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binaryString);
}

function sniff(bytes: Uint8Array): string {
  if (bytes[0] === 0x89 && bytes[1] === 0x50) return "image/png";
  if (bytes[0] === 0x52 && bytes[1] === 0x49) return "image/webp";
  return "image/jpeg";
}
