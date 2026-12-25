import { describe, expect, it } from "vitest";
import { PublicationFormat, type PublishRequest } from "@/modules/publishing";
import { ProviderError } from "@/modules/shared/domain/valueobject/provider-error";
import { UnansweredError } from "@/modules/shared/domain/valueobject/unanswered-error";
import { FacebookPublisher } from "@/plugins/meta/facebook-publisher";
import { InstagramPublisher } from "@/plugins/meta/instagram-publisher";
import { MetaClientImpl } from "@/plugins/meta/meta-client-impl";
import { YoutubeClientImpl } from "@/plugins/youtube/youtube-client-impl";

type Answer = () => Response;
const LOST: Answer = () => {
  throw new TypeError("fetch failed");
};
const json =
  (body: object, status = 200): Answer =>
  () =>
    Response.json(body, { status });

/** Answers each request with the first matching rule, and remembers what was asked. */
function network(rules: [RegExp, Answer][]): { http: typeof fetch; calls: string[] } {
  const calls: string[] = [];
  const http = (async (url: string, init?: RequestInit) => {
    const range: string = new Headers(init?.headers).get("content-range") ?? "";
    const body: string = typeof init?.body === "string" ? init.body : "";
    const call: string = [init?.method ?? "GET", url, body, range].filter(Boolean).join(" ");
    calls.push(call);
    const rule: [RegExp, Answer] | undefined = rules.find(([pattern]) => pattern.test(call));
    if (!rule) throw new Error("Unexpected request: " + call);
    return rule[1]();
  }) as typeof fetch;
  return { http, calls };
}

const image: PublishRequest["media"][number] = {
  url: "https://media.test/results/a.jpg",
  kind: "image",
  read: async () => new Uint8Array([1]),
};
const post: PublishRequest = {
  format: PublicationFormat.PHOTO,
  media: [image],
  caption: "Rain in Hanoi",
  altText: "",
  locationId: null,
  collaborators: [],
  aiLabel: true,
  paidPartnership: false,
};

describe("Instagram: the answer to publishing gets lost", () => {
  const publish = (rules: [RegExp, Answer][]) => {
    const { http, calls } = network([[/POST .*\/ig\/media .*image_url/, json({ id: "box" })], ...rules]);
    const outcome = new InstagramPublisher(new MetaClientImpl("t", "ig", "v26.0", http), async () => {}).publish(post);
    return { outcome, calls };
  };
  /** Ready before publishing, then what Instagram says about the container afterwards. */
  const container = (after: Answer): [RegExp, Answer] => {
    let asked: number = 0;
    return [/box\?fields=status_code/, () => (asked++ ? after() : Response.json({ status_code: "FINISHED" }))];
  };
  const newest: [RegExp, Answer] = [
    /GET .*\/ig\/media\?/,
    json({
      data: [
        { id: "other", caption: "Something else", timestamp: new Date().toISOString() },
        { id: "old", caption: post.caption, timestamp: "2020-01-01T00:00:00+0000" },
        {
          id: "mine",
          caption: post.caption,
          permalink: "https://instagram.com/p/mine",
          timestamp: new Date().toISOString(),
        },
      ],
    }),
  ];

  it.each([
    ["no answer", LOST],
    ["a server error", json({ error: { message: "Try again" } }, 500)],
    ["an error although it was posted", json({ error: { message: "Forbidden" } }, 403)],
  ])("finds the post that went online after %s, and never sends it again", async (_name, answer) => {
    const { outcome, calls } = publish([
      [/media_publish/, answer],
      container(json({ status_code: "PUBLISHED" })),
      newest,
    ]);
    expect(await outcome).toEqual({
      platform: "instagram",
      ok: true,
      id: "mine",
      permalink: "https://instagram.com/p/mine",
    });
    expect(calls.filter((call) => call.includes("media_publish"))).toHaveLength(1);
  });

  it("says that it does not know while the container does not tell", async () => {
    for (const after of [json({ status_code: "FINISHED" }), LOST])
      await expect(publish([[/media_publish/, LOST], container(after)]).outcome).rejects.toThrow(UnansweredError);
  });

  it("is sure that nothing was posted when the container failed, or was never made", async () => {
    const failed: unknown = await publish([
      [/media_publish/, LOST],
      container(json({ status_code: "ERROR" })),
    ]).outcome.catch((error: unknown) => error);
    const { http } = network([[/\/ig\/media /, LOST]]);
    const neverMade: unknown = await new InstagramPublisher(new MetaClientImpl("t", "ig", "v26.0", http))
      .publish(post)
      .catch((error: unknown) => error);
    for (const error of [failed, neverMade]) {
      expect(error).toBeInstanceOf(ProviderError);
      expect(error).not.toBeInstanceOf(UnansweredError);
      expect(String(error)).toContain("Nothing was posted");
    }
  });

  it("keeps a clear refusal as it is", async () => {
    const refused = publish([
      [/media_publish/, json({ error: { message: "Too many posts today" } }, 400)],
      container(json({ status_code: "FINISHED" })),
    ]);
    await expect(refused.outcome).rejects.toThrow("Too many posts today");
  });
});

describe("Facebook: the answer to publishing gets lost", () => {
  const publish = (request: PublishRequest, rules: [RegExp, Answer][]) =>
    new FacebookPublisher(
      new MetaClientImpl(
        "t",
        "ig",
        "v26.0",
        network([[/page\?fields=access_token/, json({ access_token: "p" })], ...rules]).http,
      ),
      "page",
    ).publish(request);

  it("does not know whether a post is online, but knows that a hidden upload is not", async () => {
    await expect(publish(post, [[/page\/photos/, LOST]])).rejects.toThrow(UnansweredError);
    const carousel: PublishRequest = { ...post, format: PublicationFormat.CAROUSEL, media: [image, image] };
    await expect(publish(carousel, [[/page\/photos/, LOST]])).rejects.toThrow("Nothing was posted");
    await expect(
      publish(carousel, [
        [/page\/photos/, json({ id: "photo" })],
        [/page\/feed/, LOST],
      ]),
    ).rejects.toThrow(UnansweredError);
  });
});

describe("YouTube: the answer to an upload gets lost", () => {
  const address: string = "https://www.googleapis.com/upload/youtube/v3/videos?upload_id=1";
  const upload = (rules: [RegExp, Answer][]) => {
    const { http, calls } = network([
      [/POST .*uploadType=resumable/, () => new Response(null, { headers: { location: address } })],
      ...rules,
    ]);
    const video: Blob = new Blob(["sample"], { type: "video/mp4" });
    const outcome = new YoutubeClientImpl("token", http).uploadVideo(video, {
      snippet: { title: "Rain", description: "", categoryId: "22" },
      status: { privacyStatus: "public", selfDeclaredMadeForKids: false, containsSyntheticMedia: true },
    });
    return { outcome, calls };
  };

  it("asks the upload address, which gives the same answer again", async () => {
    const { outcome, calls } = upload([
      [/PUT .* bytes \*\/6$/, json({ id: "video" })],
      [/PUT/, LOST],
    ]);
    expect(await outcome).toBe("video");
    expect(calls).toHaveLength(3);
  });

  it("is sure that nothing was posted when the video did not arrive as a whole", async () => {
    const { outcome } = upload([
      [/PUT .* bytes/, () => new Response(null, { status: 308 })],
      [/PUT/, json({}, 503)],
    ]);
    const error: unknown = await outcome.catch((reason: unknown) => reason);
    expect(error).not.toBeInstanceOf(UnansweredError);
    expect(String(error)).toContain("Nothing was posted");
  });

  it("says that it does not know when the upload address does not answer either, or not clearly", async () => {
    await expect(upload([[/PUT/, LOST]]).outcome).rejects.toThrow(UnansweredError);
    await expect(upload([[/PUT/, () => new Response("<html>")]]).outcome).rejects.toThrow(UnansweredError);
  });

  it("does not call a lost reply to a comment a failure to try again", async () => {
    const client: YoutubeClientImpl = new YoutubeClientImpl("token", network([[/comments/, LOST]]).http);
    await expect(client.post("comments", {})).rejects.toThrow(UnansweredError);
    await expect(client.get("comments")).rejects.toThrow("Try again shortly");
  });
});
