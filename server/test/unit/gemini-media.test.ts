import { describe, expect, it } from "vitest";
import type { GeneratedImage, GeneratedVideo } from "@/modules/character";
import { fromBase64, toBase64 } from "@/modules/shared/domain/util/base64";
import { imageSizeOf } from "@/modules/shared/domain/util/image-size";
import type { JsonObject } from "@/modules/shared/domain/valueobject/json-value";
import type { MediaQuality } from "@/modules/shared/domain/valueobject/media-quality";
import { QuotaExhausted } from "@/modules/shared/domain/valueobject/quota-exhausted";
import type { QuotaLimiter } from "@/modules/shared/infra/client/model/quota-limiter";
import { GeminiImageGenerator, GEMINI_IMAGES_PER_DAY, nearestRatio } from "@/plugins/gemini/gemini-image-generator";
import { GeminiInteractions } from "@/plugins/gemini/gemini-interactions";
import { GeminiVideoGenerator } from "@/plugins/gemini/gemini-video-generator";

type Call = { method: string; url: string; body: JsonObject; key: string | null };

/** A JPEG header that says 1817 × 2272, as the real model answers for 4:5. */
const JPEG: Uint8Array = new Uint8Array([
  0xff, 0xd8, 0xff, 0xe0, 0x00, 0x04, 0x00, 0x00, 0xff, 0xc0, 0x00, 0x11, 0x08, 0x08, 0xe0, 0x07, 0x19, 0x03, 0x01,
]);
const PNG: Uint8Array = new Uint8Array(32);
PNG.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 73, 72, 68, 82, 0, 0, 2, 0, 0, 0, 1, 0]);

class CountingLimiter implements QuotaLimiter {
  constructor(private used: Record<string, number> = {}) {}
  async acquire(model: string): Promise<void> {
    this.used[model] = (this.used[model] ?? 0) + 1;
  }
  async usedToday(model: string): Promise<number> {
    return this.used[model] ?? 0;
  }
  async usedTodayAll(): Promise<Record<string, number>> {
    return { ...this.used };
  }
  async prune(): Promise<void> {}
}

function fakeGoogle(answer: (call: Call) => Response): { http: typeof fetch; calls: Call[] } {
  const calls: Call[] = [];
  const http: typeof fetch = async (input, init) => {
    const call: Call = {
      method: init?.method ?? "GET",
      url: String(input),
      body: init?.body ? (JSON.parse(String(init.body)) as JsonObject) : {},
      key: new Headers(init?.headers).get("x-goog-api-key"),
    };
    calls.push(call);
    return answer(call);
  };
  return { http, calls };
}

const output = (content: JsonObject[]): Response =>
  Response.json({ id: "int-1", status: "completed", steps: [{ type: "thought" }, { type: "model_output", content }] });

describe("base64 and image size", () => {
  it("round trips, with or without a data prefix", () => {
    const bytes: Uint8Array = Uint8Array.from({ length: 70_000 }, (_, index) => index % 256);
    expect(fromBase64(toBase64(bytes))).toEqual(bytes);
    expect(fromBase64("data:image/png;base64," + toBase64(PNG))).toEqual(PNG);
  });

  it("reads the size of a JPEG and a PNG, and gives up on anything else", () => {
    expect(imageSizeOf(JPEG)).toEqual({ width: 1817, height: 2272 });
    expect(imageSizeOf(PNG)).toEqual({ width: 512, height: 256 });
    expect(imageSizeOf(new Uint8Array([1, 2, 3, 4, 5]))).toBeNull();
    expect(imageSizeOf(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]))).toBeNull();
  });
});

describe("Gemini pictures", () => {
  const make = (http: typeof fetch, quality: MediaQuality = "standard", limiter = new CountingLimiter()) =>
    new GeminiImageGenerator(new GeminiInteractions("g-key", limiter, http), () => quality);
  const input = {
    prompt: "on a balcony",
    references: [{ bytes: PNG, mimeType: "image/png", name: "a.png" }],
    width: 1080,
    height: 1350,
  };

  it("asks for a 2K JPEG in the right shape with her references, keeps nothing at Google, takes the last picture", async () => {
    const google = fakeGoogle(() =>
      output([
        { type: "image", data: toBase64(PNG), mime_type: "image/png" },
        { type: "text", text: "Here it is" },
        { type: "image", data: toBase64(JPEG), mime_type: "image/jpeg" },
      ]),
    );
    const image: GeneratedImage = await make(google.http).generate(input);
    expect(image).toEqual({ bytes: JPEG, mimeType: "image/jpeg", width: 1817, height: 2272 });
    expect(google.calls).toHaveLength(1);
    expect(google.calls[0]).toMatchObject({
      method: "POST",
      url: "https://generativelanguage.googleapis.com/v1beta/interactions",
      key: "g-key",
      body: {
        model: "gemini-nano-banana-3",
        store: false,
        input: [
          { type: "text", text: "on a balcony" },
          { type: "image", mime_type: "image/png", data: toBase64(PNG) },
        ],
        response_format: { type: "image", mime_type: "image/jpeg", aspect_ratio: "4:5", image_size: "2K" },
      },
    });
  });

  it("best quality uses the stronger model; the shape is the closest one offered", async () => {
    const google = fakeGoogle(() => output([{ type: "image", data: toBase64(JPEG) }]));
    await make(google.http, "best").generate({ ...input, width: 1080, height: 1920 });
    expect(google.calls[0]?.body).toMatchObject({
      model: "gemini-3-pro-image",
      response_format: { aspect_ratio: "9:16" },
    });
    expect([nearestRatio(1080, 1080), nearestRatio(1200, 800), nearestRatio(1920, 1080)]).toEqual([
      "1:1",
      "3:2",
      "16:9",
    ]);
  });

  it("stops at the day's safety limit before asking Google, whichever model made the pictures", async () => {
    const google = fakeGoogle(() => output([]));
    const limiter = new CountingLimiter({
      "gemini-3-pro-image": 20,
      "gemini-nano-banana-3": GEMINI_IMAGES_PER_DAY - 20,
    });
    await expect(make(google.http, "standard", limiter).generate(input)).rejects.toThrow(QuotaExhausted);
    expect(google.calls).toHaveLength(0);
  });

  it("says why there is no picture: no billing, a refusal, a wrong key", async () => {
    const answer = (response: () => Response): Promise<GeneratedImage> =>
      make(fakeGoogle(response).http).generate(input);
    const error = (status: number, message: string) => (): Response =>
      Response.json({ error: { message } }, { status });
    await expect(answer(error(429, "You exceeded your quota"))).rejects.toThrow(/exceeded your quota.*billing/);
    const free: string = "Rate limit exceeded for model gemini-nano-banana-3 (limit: 0 requests per day on Free Tier).";
    await expect(answer(error(429, free))).rejects.toThrow(/no pictures or videos with a free Gemini key/);
    await expect(answer(() => output([{ type: "text", text: "I cannot make this" }]))).rejects.toThrow(
      /made no image \(I cannot make this\)/,
    );
    await expect(answer(error(400, "API key not valid"))).rejects.toThrow("API key not valid");
  });
});

describe("Gemini clips", () => {
  const make = (http: typeof fetch, quality: MediaQuality = "standard") =>
    new GeminiVideoGenerator(
      "g-key",
      new GeminiInteractions("g-key", new CountingLimiter(), http),
      () => quality,
      http,
      async () => undefined,
    );
  const input = { prompt: "she waves", firstFrame: { bytes: JPEG, mimeType: "image/jpeg", name: "f.jpg" }, seconds: 8 };
  const video: Uint8Array = new Uint8Array([0, 0, 0, 24, 102, 116, 121, 112]);

  it("animates the picture, waits for the file, downloads it, then removes both copies at Google", async () => {
    let checks: number = 0;
    const google = fakeGoogle(({ method, url }) => {
      if (method === "POST")
        return output([
          {
            type: "video",
            mime_type: "video/mp4",
            uri: "https://generativelanguage.googleapis.com/v1beta/files/abc-1:download?alt=media",
          },
        ]);
      if (method === "DELETE") return Response.json({});
      if (url.endsWith("alt=media")) return new Response(video as Uint8Array<ArrayBuffer>);
      return Response.json({ state: ++checks < 3 ? "PROCESSING" : "ACTIVE" });
    });
    const clip: GeneratedVideo = await make(google.http).generate(input);
    expect(clip).toEqual({ bytes: video, mimeType: "video/mp4", width: 720, height: 1280 });
    expect(google.calls[0]?.body).toMatchObject({
      model: "gemini-omni-1.2-flash",
      input: [{ type: "image" }, { type: "text", text: "she waves" }],
      response_format: { type: "video", aspect_ratio: "9:16", duration: "8s", resolution: "720p", delivery: "uri" },
    });
    expect(checks).toBe(3);
    expect(google.calls.filter(({ method }) => method === "DELETE").map(({ url }) => url)).toEqual([
      "https://generativelanguage.googleapis.com/v1beta/files/abc-1",
      "https://generativelanguage.googleapis.com/v1beta/interactions/int-1",
    ]);
  });

  it("best quality is 1080p; the length stays within what the model makes", async () => {
    const google = fakeGoogle(() => Response.json({ error: { message: "stop here" } }, { status: 400 }));
    await expect(make(google.http, "best").generate({ ...input, seconds: 40 })).rejects.toThrow("stop here");
    expect(google.calls[0]?.body).toMatchObject({ response_format: { duration: "10s", resolution: "1080p" } });
  });

  it("never sends the key to an address from the answer", async () => {
    const google = fakeGoogle(({ method }) =>
      method === "POST"
        ? output([{ type: "video", uri: "https://evil.example/files/x1:download?alt=media" }])
        : Response.json({ state: "FAILED" }),
    );
    await expect(make(google.http).generate(input)).rejects.toThrow("The video could not be made");
    expect(google.calls.every(({ url }) => url.startsWith("https://generativelanguage.googleapis.com/"))).toBe(true);
    const odd = fakeGoogle(() => output([{ type: "video", uri: "https://evil.example/steal" }]));
    await expect(make(odd.http).generate(input)).rejects.toThrow("no video file");
  });
});
