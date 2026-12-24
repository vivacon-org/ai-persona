import { describe, expect, it } from "vitest";
import { GeminiClientImpl } from "@/plugins/gemini/gemini-client-impl";
import { GeminiVideoFiles, videoPart } from "@/plugins/gemini/gemini-video-files";
import { QuotaExhausted } from "@/modules/shared/domain/valueobject/quota-exhausted";
import type { QuotaLimiter } from "@/modules/shared/infra/client/model/quota-limiter";

const GOOGLE = "https://generativelanguage.googleapis.com";
const video: Uint8Array = new Uint8Array([0, 0, 0, 20, ...new TextEncoder().encode("ftypisom")]);
type Call = { method: string; url: string; body: unknown };

/** Google's Files API and one model, from memory. */
function fakeGoogle(states: string[], answer: () => Response): { http: typeof fetch; calls: Call[] } {
  const calls: Call[] = [];
  const file = () => ({ name: "files/a", uri: "gs://a", mimeType: "video/mp4", state: states.shift() ?? "ACTIVE" });
  const http = (async (url: string, init?: RequestInit) => {
    calls.push({ method: init?.method ?? "GET", url, body: init?.body });
    if (url === GOOGLE + "/upload/v1beta/files")
      return new Response("{}", { headers: { "x-goog-upload-url": "https://upload.test/1" } });
    if (url === "https://upload.test/1") return Response.json({ file: file() });
    if (url === GOOGLE + "/v1beta/files/a") return Response.json(file());
    return answer();
  }) as object as typeof fetch;
  return { http, calls };
}
const limiter: QuotaLimiter = { acquire: async () => undefined } as object as QuotaLimiter;
const ok = (): Response => Response.json({ candidates: [{ content: { parts: [{ text: '{"a":"b"}' }] } }] });
const ask = (http: typeof fetch, shown: Uint8Array = video): Promise<unknown> =>
  new GeminiClientImpl("key", limiter, http, "https://gateway.test").json(
    ["m"],
    "s",
    "t",
    [],
    { type: "OBJECT" },
    0,
    shown,
  );

describe("a video for Gemini", () => {
  it("is uploaded as raw bytes, named in the model call, then deleted", async () => {
    const { http, calls } = fakeGoogle([], ok);
    expect(await ask(http)).toEqual({ a: "b" });
    expect(calls.map(({ method, url }) => method + " " + url)).toEqual([
      `POST ${GOOGLE}/upload/v1beta/files`,
      "POST https://upload.test/1",
      "POST https://gateway.test/v1beta/models/m:generateContent",
      `DELETE ${GOOGLE}/v1beta/files/a`,
    ]);
    expect(calls[1]!.body).toBe(video);
    expect(String(calls[2]!.body)).toContain('"file_uri":"gs://a"');
  });

  it("is deleted also when the model fails", async () => {
    const { http, calls } = fakeGoogle([], () =>
      Response.json({ error: { message: "PerDay quota" } }, { status: 429 }),
    );
    await expect(ask(http)).rejects.toBeInstanceOf(QuotaExhausted);
    expect(calls.at(-1)!.method).toBe("DELETE");
  });

  it("waits until Gemini has processed it, and says when it cannot be read", async () => {
    const waits: number[] = [];
    const wait = async (ms: number): Promise<void> => void waits.push(ms);
    const slow = fakeGoogle(["PROCESSING", "PROCESSING", "ACTIVE"], ok);
    expect((await new GeminiVideoFiles("key", slow.http, wait).upload(video)).state).toBe("ACTIVE");
    expect(waits).toHaveLength(2);
    const broken = fakeGoogle(["PROCESSING", "FAILED"], ok);
    await expect(new GeminiVideoFiles("key", broken.http, wait).upload(video)).rejects.toThrow("could not read");
    expect(broken.calls.at(-1)!.method).toBe("DELETE");
  });

  it("is looked at more closely when it is short", () => {
    const fps = (videoDuration: string): unknown =>
      videoPart({ uri: "u", videoMetadata: { videoDuration } }).video_metadata;
    expect(fps("8s")).toEqual({ fps: 5 });
    expect(fps("50.4s")).toEqual({ fps: 2 });
    expect(fps("600s")).toEqual({ fps: 1 });
  });
});
