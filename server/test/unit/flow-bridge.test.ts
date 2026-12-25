import { describe, expect, it } from "vitest";
import { configFrom } from "@/modules/shared/infra/config/config";
import type { JsonObject } from "@/modules/shared/domain/valueobject/json-value";
import { FLOW_NOT_SET_UP, FlowBridgeClient } from "@/plugins/flow/flow-bridge-client";
import { FlowImageGenerator } from "@/plugins/flow/flow-image-generator";
import { FlowVideoGenerator } from "@/plugins/flow/flow-video-generator";

const BASE: string = "http://127.0.0.1:8790";
const PICTURE = { bytes: new Uint8Array([1, 2, 3]), mimeType: "image/png", name: "a.png" };

type Call = { method: string; path: string; body: JsonObject; auth: string | null };

function fakeBridge(answers: ((call: Call) => Response)[]): { http: typeof fetch; calls: Call[] } {
  const calls: Call[] = [];
  const http: typeof fetch = async (input, init) => {
    const call: Call = {
      method: init?.method ?? "GET",
      path: String(input).replace(`${BASE}/v1/`, ""),
      body: init?.body ? (JSON.parse(String(init.body)) as JsonObject) : {},
      auth: new Headers(init?.headers).get("authorization"),
    };
    calls.push(call);
    const answer = answers.length > 1 ? answers.shift() : answers[0];
    if (!answer) throw new Error("No answer left");
    return answer(call);
  };
  return { http, calls };
}

const job = (status: string, more: JsonObject = {}): Response =>
  Response.json({ id: "j1", status, error: null, output: null, ...more });
const client = (http: typeof fetch, url: string | null = BASE): FlowBridgeClient =>
  new FlowBridgeClient(url, "fb_key", http, async () => undefined);

describe("Flow through the bridge", () => {
  it("orders a video from the first picture, waits for it and reports its real size", async () => {
    const output: JsonObject = { mimeType: "video/mp4", width: 1080, height: 1920 };
    const bridge = fakeBridge([
      () => job("queued"),
      () => job("running"),
      () => job("done", { output }),
      () => new Response(new Uint8Array([9, 9])),
    ]);
    const video = await new FlowVideoGenerator(client(bridge.http)).generate({
      prompt: "she waves",
      firstFrame: PICTURE,
      seconds: 8,
    });
    expect(video).toEqual({ bytes: new Uint8Array([9, 9]), mimeType: "video/mp4", width: 1080, height: 1920 });
    expect(bridge.calls.map(({ method, path }) => `${method} ${path}`)).toEqual([
      "POST jobs",
      "GET jobs/j1",
      "GET jobs/j1",
      "GET jobs/j1/output",
    ]);
    expect(bridge.calls[0]?.body).toEqual({
      kind: "video",
      prompt: "she waves",
      files: [{ name: "a.png", mimeType: "image/png", data: "AQID" }],
    });
    expect(bridge.calls.every(({ auth }) => auth === "Bearer fb_key")).toBe(true);
  });

  it("asks for a tall picture for a Story or the start of a Reel, not for a post", async () => {
    const tall = async (width: number, height: number): Promise<unknown> => {
      const output: JsonObject = { mimeType: "image/jpeg", width, height };
      const bridge = fakeBridge([() => job("done", { output }), () => new Response(new Uint8Array([9]))]);
      await new FlowImageGenerator(client(bridge.http)).generate({ prompt: "x", references: [], width, height });
      return bridge.calls[0]?.body.tall;
    };
    expect(await tall(1080, 1920)).toBe(true);
    expect(await tall(1080, 1350)).toBeUndefined();
  });

  it("passes on what Flow said when it made nothing", async () => {
    const bridge = fakeBridge([() => job("failed", { error: "Flow said: not enough credits" })]);
    const pictures = new FlowImageGenerator(client(bridge.http));
    await expect(pictures.generate({ prompt: "x", references: [], width: 1080, height: 1350 })).rejects.toThrow(
      "not enough credits",
    );
  });

  it("takes a job back when it waited too long", async () => {
    const bridge = fakeBridge([() => job("queued")]);
    const pictures = new FlowImageGenerator(client(bridge.http));
    await expect(pictures.generate({ prompt: "x", references: [], width: 1, height: 1 })).rejects.toThrow("too long");
    expect(bridge.calls.at(-1)).toMatchObject({ method: "DELETE", path: "jobs/j1" });
  });

  it("the Test button says what is missing, and never shows the key", async () => {
    const answer = (status: JsonObject): typeof fetch => fakeBridge([() => Response.json(status)]).http;
    await expect(client(answer({}), null).check()).rejects.toThrow(FLOW_NOT_SET_UP);
    await expect(client(answer({ extension: false, paused: null })).check()).rejects.toThrow("no Flow tab");
    await expect(client(answer({ extension: true, paused: "unusual activity" })).check()).rejects.toThrow("paused");
    expect(await client(answer({ extension: true, paused: null, usedToday: 2, dailyLimit: 30 })).check()).toBe(
      "Flow tab connected, 2 of 30 jobs used today",
    );
    const refused = client(fakeBridge([() => new Response("{}", { status: 401 })]).http).check();
    await expect(refused).rejects.toThrow("does not accept this key");
    await expect(refused).rejects.not.toThrow("fb_key");
    const down: typeof fetch = async () => {
      throw new TypeError("connect ECONNREFUSED");
    };
    await expect(client(down).check()).rejects.toThrow("does not answer");
  });

  it("takes the bridge's address from the operator's settings only", () => {
    expect(configFrom({}).mediaBridgeUrl).toBeNull();
    expect(configFrom({ MEDIA_BRIDGE_URL: `${BASE}/` }).mediaBridgeUrl).toBe(BASE);
  });
});
