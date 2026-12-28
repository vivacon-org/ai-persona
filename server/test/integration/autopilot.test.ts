import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Hono } from "hono";
import { afterEach, beforeEach, describe, expect, it, type Mock, vi } from "vitest";
import { makeApp } from "@/app/app";
import type { Container } from "@/app/build";
import { localRuntime } from "@/app/container";
import type { PipelineCounts } from "@/app/pipeline-counts";
import { buildPlatform, type Platform } from "@/app/platform";
import type { Runtime } from "@/app/runtime";
import {
  type AutopilotRunView,
  AutopilotRunRepoImpl,
  type AutopilotSettings,
  type AutopilotView,
  RunStatus,
  RunStep,
  type WatermarkCleaner,
} from "@/modules/autopilot";
import type { GenerateImageInput, GenerateVideoInput } from "@/modules/character";
import { PublicationFormat, PublicationStatus } from "@/modules/publishing";
import { DAY, HOUR } from "@/modules/shared/domain/port/clock";
import type { TextAi } from "@/modules/shared/domain/port/text-ai";
import { QuotaExhausted } from "@/modules/shared/domain/valueobject/quota-exhausted";
import type { TextAiRequest } from "@/modules/shared/domain/valueobject/text-ai-request";
import { FakeFeed, FakePublisher, fetched, MemoryMailer, MemoryStore, readJson, testConfig } from "../support/helpers";
import { fakePlugin } from "../support/fake-plugin";

const NOW: number = Date.UTC(2026, 11, 25, 6);
const JPEG: number[] = [0xff, 0xd8, 0xff, 0xe0];
const SETTINGS = {
  enabled: true,
  approval: "ask",
  media: "photos",
  times: ["12:00"],
  timeZone: "UTC",
  platforms: [],
  note: "",
  presetId: null,
  offerEvery: 0,
};

/** Writes ideas and captions, and gives the scores it is told to; 90 when there are none left. */
class FakeTextAi implements TextAi {
  scores: { score: number; problems?: string[]; forbidden?: string }[] = [];
  requests: TextAiRequest[] = [];
  failure: Error | null = null;
  async listModels(): Promise<string[]> {
    return [];
  }
  async json<T>(request: TextAiRequest): Promise<T> {
    if (this.failure) throw this.failure;
    this.requests.push(request);
    const fields: string[] = Object.keys(request.schema.properties ?? {});
    if (fields.includes("score")) {
      const { score, problems = [], forbidden = "no" } = this.scores.shift() ?? { score: 90 };
      return { score: String(score), problems, forbidden } as T;
    }
    const answer: Record<string, unknown> = Object.fromEntries(fields.map((field) => [field, `her ${field}`]));
    const shot = Object.fromEntries(
      Object.keys(request.schema.properties?.shots?.items?.properties ?? {}).map((field) => [field, `the ${field}`]),
    );
    return {
      ...answer,
      hashtags: ["day"],
      cuts: [],
      shots: [
        { ...shot, start: "0", end: "4", cut: "yes", dialogue: "none" },
        { ...shot, start: "4", end: "8", cut: "no", dialogue: "none" },
      ],
    } as T;
  }
  checks(): TextAiRequest[] {
    return this.requests.filter((request) => request.schema.properties?.score);
  }
}

/** A trend post with several pictures and videos, in this order. */
const carousel = (id: string, types: ("IMAGE" | "VIDEO")[]): ReturnType<typeof fetched> =>
  fetched(id, {
    postedAt: NOW - 5 * HOUR,
    mediaType: "CAROUSEL_ALBUM",
    media: types.map((type, index) => ({
      type,
      url: `https://cdn/${id}-${index}.${type === "VIDEO" ? "mp4" : "jpg"}`,
      thumbnailUrl: type === "VIDEO" ? `https://cdn/${id}-${index}.jpg` : null,
    })),
  });

describe("Autopilot", () => {
  let runtime: Runtime;
  let platform: Platform;
  let app: Hono;
  let media: MemoryStore;
  let ai: FakeTextAi;
  let feed: FakeFeed;
  let pictures: GenerateImageInput[];
  let clips: GenerateVideoInput[];
  let everywhere: FakePublisher;
  let videosOnly: FakePublisher;

  const send = (method: string, path: string, cookie: string, body?: unknown): Response | Promise<Response> =>
    app.request(path, {
      method,
      headers: { "Content-Type": "application/json", cookie },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  async function ask(method: string, path: string, cookie: string, body?: unknown): Promise<AutopilotView> {
    const res: Response = await send(method, "/api/autopilot" + path, cookie, body);
    expect(res.status, await res.clone().text()).toBe(200);
    return readJson(res);
  }
  const turnOn = (cookie: string, over: Partial<AutopilotSettings> = {}): Promise<AutopilotView> =>
    ask("PUT", "/settings", cookie, { ...SETTINGS, ...over });
  const at = (day: number, hour: number): number => Date.UTC(2026, 11, day) + hour * HOUR;
  const only = ({ runs }: AutopilotView): AutopilotRunView => runs[0]!;
  /** The pictures and clips in the storage, by their file name. */
  const files = (): (string | undefined)[] =>
    [...media.files.keys()].filter((key) => key.startsWith("results/")).map((key) => key.split("/").at(-1));
  const fileOf = (run: AutopilotRunView | undefined): string | undefined => run?.results[0]?.file.split("/").at(-1);

  /** A persona with trends to work from. */
  async function joinAs(email: string): Promise<{ cookie: string; persona: Container }> {
    const res: Response = await send("POST", "/api/auth/register", "", { email, password: "a password" });
    const cookie: string = res.headers.get("set-cookie")!.split(";")[0]!;
    const { personaId } = await readJson<{ personaId: string }>(await send("GET", "/api/auth/status", cookie));
    const persona: Container = await platform.personaContainer(personaId);
    const source = await readJson<{ id: string }>(
      await send("POST", "/api/sources", cookie, { kind: "account", name: "tina" }),
    );
    await persona.trendFetchService.fetchSource(source.id);
    return { cookie, persona };
  }

  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: NOW });
    ai = new FakeTextAi();
    feed = new FakeFeed();
    pictures = [];
    clips = [];
    everywhere = new FakePublisher("moon");
    videosOnly = Object.assign(new FakePublisher("clips"), { formats: [PublicationFormat.REEL] });
    feed.accounts.set("tina", [
      ...["p1", "p2", "p3", "p4", "p5", "p6", "p7", "p8"].map((id) => fetched(id, { postedAt: NOW - 5 * HOUR })),
      ...["v1", "v2", "v3"].map((id) =>
        fetched(id, {
          postedAt: NOW - 5 * HOUR,
          mediaType: "VIDEO",
          media: [{ type: "VIDEO", url: `https://cdn/${id}.mp4`, thumbnailUrl: `https://cdn/${id}.jpg` }],
        }),
      ),
    ]);
    media = new MemoryStore("https://media.test");
    const config = testConfig(mkdtempSync(join(tmpdir(), "aip-autopilot-")));
    runtime = {
      ...(await localRuntime(config, ":memory:")),
      logSinks: [],
      media,
      mailer: new MemoryMailer(),
      requestLimiter: null,
      userRequestLimiter: null,
      plugins: [
        fakePlugin(
          "studio",
          ["text-ai", "image-ai", "video-ai", "trends", "publish"],
          {
            textAi: ai,
            imageAi: {
              generate: async (input) => {
                pictures.push(input);
                const bytes: Uint8Array = new Uint8Array([...JPEG, pictures.length]);
                return { bytes, mimeType: "image/jpeg", width: input.width, height: input.height };
              },
            },
            videoAi: {
              generate: async (input) => {
                clips.push(input);
                return { bytes: new Uint8Array([7]), mimeType: "video/mp4", width: 720, height: 1280 };
              },
            },
            trends: feed,
            publishers: [everywhere, videosOnly],
          },
          true,
        ),
      ],
    };
    platform = buildPlatform(config, runtime);
    app = makeApp(platform);
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("is off by default: nothing is made and nothing is paid for", async () => {
    const { cookie } = await joinAs("a@example.com");
    expect(await ask("POST", "/run", cookie)).toMatchObject({ settings: { enabled: false }, runs: [] });
    expect(pictures).toHaveLength(0);
  });

  it("asks first: makes the posts of the next two days and waits; approving schedules them", async () => {
    const { cookie, persona } = await joinAs("a@example.com");
    const view: AutopilotView = await turnOn(cookie, { note: "She loves old bicycles" });
    expect(view.runs.map((run) => [run.slotAt, run.status, run.score])).toEqual([
      [at(25, 12), RunStatus.REVIEW, 90],
      [at(26, 12), RunStatus.REVIEW, 90],
    ]);
    const [first, second] = view.runs;
    expect(first?.publication).toMatchObject({
      status: PublicationStatus.DRAFT,
      caption: "her caption",
      aiLabel: true,
      platforms: ["moon"], // the other network takes videos only
    });
    expect(first?.results[0]?.file).toMatch(/\.jpg$/);
    expect(first?.candidateId).not.toBe(second?.candidateId);
    expect(ai.requests[0]?.text).toContain("She loves old bicycles");

    // Waiting is not approval: an hour after its time nothing has gone out, and the post has moved on.
    vi.setSystemTime(at(25, 13));
    await persona.publishingService.publishDue();
    expect(everywhere.requests).toHaveLength(0);
    const later: AutopilotView = await ask("POST", "/run", cookie);
    expect(later.runs.map((run) => run.slotAt)).toEqual([at(26, 12), at(27, 12)]);
    expect(pictures).toHaveLength(2); // no new pictures while these wait

    const counts = await readJson<PipelineCounts>(await send("GET", "/api/counts", cookie));
    expect(counts).toMatchObject({ toApprove: 2, toReview: 0, ready: 0, scheduled: 0 });

    const approved: AutopilotView = await ask("POST", `/runs/${second?.id}/approve`, cookie);
    const run: AutopilotRunView | undefined = approved.runs.find(({ id }) => id === second?.id);
    expect(run).toMatchObject({
      status: RunStatus.APPROVED,
      publication: { status: PublicationStatus.SCHEDULED, scheduledAt: at(26, 12) },
    });
    expect((await send("POST", `/api/autopilot/runs/${second?.id}/approve`, cookie)).status).toBe(409);
    vi.setSystemTime(at(26, 12) + 60_000);
    await persona.publishingService.publishDue();
    expect(everywhere.requests).toHaveLength(1);
    expect(everywhere.requests[0]).toMatchObject({ aiLabel: true, format: PublicationFormat.PHOTO });
  });

  it("makes a weak picture again with what was wrong, and keeps the best one", async () => {
    const { cookie } = await joinAs("a@example.com");
    ai.scores = [
      { score: 40, problems: ["left hand has six fingers"] },
      { score: 70, problems: ["mirror shows another room"] },
      { score: 55 },
    ];
    vi.setSystemTime(at(25, 11.5)); // one slot is too near, so only one post is made
    const run: AutopilotRunView = only(await turnOn(cookie));
    expect(pictures.slice(0, 3).map(({ prompt }) => /six fingers|another room/.exec(prompt)?.[0])).toEqual([
      undefined,
      "six fingers",
      "another room",
    ]);
    expect(run).toMatchObject({ status: RunStatus.REVIEW, score: 70 });
    expect(run.slides).toMatchObject([{ score: 70, problems: ["mirror shows another room"] }]);
    expect(files()).toEqual([fileOf(run)]); // the other two are deleted
    const shown: Response = await send("GET", `/media/${run.results[0]?.file}`, cookie);
    expect([...new Uint8Array(await shown.arrayBuffer())]).toEqual([...JPEG, 2]);
  });

  it("without approval only what passed the check is scheduled; the rest still waits for the user", async () => {
    const { cookie } = await joinAs("a@example.com");
    ai.scores = [{ score: 95 }, { score: 30 }, { score: 30 }, { score: 88, forbidden: "Yes, nudity" }];
    const view: AutopilotView = await turnOn(cookie, { approval: "auto" });
    expect(view.runs.map((run) => [run.status, run.publication?.status, run.score])).toEqual([
      [RunStatus.APPROVED, PublicationStatus.SCHEDULED, 95],
      [RunStatus.REVIEW, PublicationStatus.DRAFT, 30],
    ]);
  });

  it("without approval a post a network would refuse waits for the user, with the reason", async () => {
    const { cookie } = await joinAs("a@example.com");
    everywhere.check = () => [{ level: "error", text: "Too tall for Moon." }];
    const run: AutopilotRunView = only(await turnOn(cookie, { approval: "auto" }));
    expect(run).toMatchObject({ status: RunStatus.REVIEW, problems: ["Too tall for Moon."] });
  });

  it("never posts on a network the user left out, also when the one they chose does not take the post", async () => {
    const { cookie } = await joinAs("a@example.com");
    vi.setSystemTime(at(25, 11.5));
    const run: AutopilotRunView = only(await turnOn(cookie, { approval: "auto", platforms: ["clips"] }));
    expect(run).toMatchObject({
      status: RunStatus.REVIEW,
      problems: ["Clips does not take this kind of post or these files. Take it off this post."],
      publication: { status: PublicationStatus.DRAFT, platforms: ["clips"] },
    });
  });

  it("videos: an original script, a checked first frame, then one clip for every network", async () => {
    const { cookie } = await joinAs("a@example.com");
    ai.scores = [{ score: 60, problems: ["blurred face"] }, { score: 85 }, { score: 80, problems: ["soft sound"] }];
    vi.setSystemTime(at(25, 11.5));
    const run: AutopilotRunView = only(await turnOn(cookie, { media: "videos" }));
    expect(run).toMatchObject({
      media: "video",
      status: RunStatus.REVIEW,
      score: 80,
      slides: [{ media: "video", problems: ["soft sound"] }],
      publication: { platforms: ["clips", "moon"] },
    });
    expect(run.results[0]?.file).toMatch(/\.mp4$/);
    // Only the cover was looked at: the script is new, not a remake of the Reel.
    expect(ai.requests[0]?.video).toBeUndefined();
    expect(ai.requests[0]?.system).toContain("only the cover picture");
    expect(ai.requests[0]?.system).toContain("Write the script of a new short vertical video"); // not a remake
    expect(pictures.map(({ width, height }) => [width, height])).toEqual([
      [1080, 1920],
      [1080, 1920],
    ]);
    expect(clips).toHaveLength(1);
    expect([...clips[0]!.firstFrame.bytes]).toEqual([...JPEG, 2]);
    expect(clips[0]).toMatchObject({ seconds: 8 });
    expect(clips[0]!.prompt).toContain("One single continuous shot");
    expect(ai.checks().at(-1)?.video).toBeDefined();
  });

  it("videos: no clip is paid for when no first frame is good enough; the user can ask for another one", async () => {
    const { cookie } = await joinAs("a@example.com");
    ai.scores = [{ score: 20 }, { score: 30 }, { score: 25 }];
    vi.setSystemTime(at(25, 11.5));
    const run: AutopilotRunView = only(await turnOn(cookie, { media: "videos" }));
    expect(run).toMatchObject({
      status: RunStatus.FAILED,
      error: "None of 3 pictures was good enough to become a video.",
    });
    expect(clips).toHaveLength(0);
    const again: AutopilotView = await ask("POST", `/runs/${run.id}/redo`, cookie, { note: "closer to the camera" });
    expect(again.runs.find(({ id }) => id === run.id)).toMatchObject({ status: RunStatus.REVIEW, media: "video" });
    expect(pictures[3]?.prompt).toContain("closer to the camera");
    expect(files()).toEqual([fileOf(only(again))]); // the first frame goes when the clip is finished
  });

  it("both: photos and videos take turns", async () => {
    const { cookie } = await joinAs("a@example.com");
    const { runs }: AutopilotView = await turnOn(cookie, { media: "both", times: ["10:00", "18:00"] });
    expect(runs.map((run) => run.media)).toEqual(["video", "photo", "video", "photo"]);
  });

  it("reject deletes the post, its picture and the idea, and does not suggest the trend again", async () => {
    const { cookie, persona } = await joinAs("a@example.com");
    vi.setSystemTime(at(25, 11.5));
    const run: AutopilotRunView = only(await turnOn(cookie));
    const trend: string = (await persona.candidatesService.list())[0]!.postId;
    const after: AutopilotView = await ask("POST", `/runs/${run.id}/reject`, cookie);
    expect(after.runs.map(({ id, slotAt }) => [id === run.id, slotAt])).toEqual([[false, run.slotAt]]);
    expect(files()).toEqual([fileOf(after.runs[0])]);
    expect((await persona.postsService.list()).map(({ id }) => id)).toEqual([after.runs[0]?.publicationId]);
    expect((await persona.trendsService.list()).map(({ id }) => id)).not.toContain(trend);
    expect((await send("POST", `/api/autopilot/runs/${run.id}/redo`, cookie, {})).status).toBe(409);
  });

  it("rejecting everything stops at three new posts a day for each planned time", async () => {
    const { cookie } = await joinAs("a@example.com");
    vi.setSystemTime(at(25, 11.5));
    let view: AutopilotView = await turnOn(cookie);
    for (let i: number = 0; i < 5 && view.runs.length; i++)
      view = await ask("POST", `/runs/${only(view).id}/reject`, cookie);
    expect(view.runs).toHaveLength(0);
    expect(pictures).toHaveLength(3);
  });

  it("follows what the user does with the post in Posts", async () => {
    const { cookie, persona } = await joinAs("a@example.com");
    const [first, second] = (await turnOn(cookie)).runs;
    await persona.publishingService.submit(first!.publicationId!, "schedule", at(25, 20));
    await persona.postsService.remove(second!.publicationId!);
    const { runs }: AutopilotView = await ask("POST", "/run", cookie);
    expect(runs.find(({ id }) => id === first?.id)?.status).toBe(RunStatus.APPROVED);
    expect(runs.some(({ id }) => id === second?.id)).toBe(false);
    await persona.publishingService.unschedule(first!.publicationId!);
    const back: AutopilotView = await ask("POST", "/run", cookie);
    expect(back.runs.find(({ id }) => id === first?.id)?.status).toBe(RunStatus.REVIEW);
  });

  it("waits when the AI has no quota left or there is no trend, and goes on later without counting it as a failure", async () => {
    const { cookie } = await joinAs("a@example.com");
    vi.setSystemTime(at(25, 11.5));
    ai.failure = new QuotaExhausted("day limit");
    for (let i: number = 0; i < 4; i++) {
      const run: AutopilotRunView = only(await turnOn(cookie));
      expect(run).toMatchObject({ status: RunStatus.PREPARING, failures: 0, error: "AI quota used up: day limit" });
    }
    ai.failure = null;
    expect(only(await ask("POST", "/run", cookie))).toMatchObject({ status: RunStatus.REVIEW, error: null });

    feed.accounts.set("tina", []);
    const { cookie: other } = await joinAs("b@example.com");
    expect(only(await turnOn(other))).toMatchObject({
      status: RunStatus.PREPARING,
      error: expect.stringContaining("No new photo in Trends") as string,
    });
  });

  it("takes another trend when the picture of the first one is gone", async () => {
    const { cookie, persona } = await joinAs("a@example.com");
    vi.setSystemTime(at(25, 11.5));
    const read = vi.spyOn(media, "fetchRemote").mockRejectedValue(new Error("picture is gone"));
    expect(only(await turnOn(cookie))).toMatchObject({ status: RunStatus.PREPARING, candidateId: null, failures: 1 });
    expect(await persona.candidatesService.list()).toHaveLength(0);
    read.mockRestore();
    expect(only(await ask("POST", "/run", cookie))).toMatchObject({ status: RunStatus.REVIEW, error: null });
    expect((await persona.trendsService.list()).filter(({ id }) => id.includes("p"))).toHaveLength(6);
  });

  it("gives up after three errors", async () => {
    const { cookie } = await joinAs("a@example.com");
    vi.setSystemTime(at(25, 11.5));
    ai.failure = new Error("broken answer");
    await turnOn(cookie);
    await ask("POST", "/run", cookie);
    expect(only(await ask("POST", "/run", cookie))).toMatchObject({ status: RunStatus.FAILED, error: "broken answer" });
  });

  it("two workers on one post never pay twice, and a step that stopped half way counts as a failure", async () => {
    const { cookie, persona } = await joinAs("a@example.com");
    vi.setSystemTime(at(25, 11.5));
    await persona.autopilotSettingsService.save({ ...SETTINGS, approval: "ask", media: "photos" });
    const [runId = ""]: string[] = await persona.autopilotPlanService.plan();
    const maker = persona.autopilotMakerService;
    expect(await maker.advance(runId)).toBe("again");
    expect(await Promise.all([maker.advance(runId), maker.advance(runId)])).toEqual(["again", "done"]);
    expect(pictures).toHaveLength(1);

    const repo: AutopilotRunRepoImpl = new AutopilotRunRepoImpl(runtime.database, persona.personaId);
    const now: number = Date.now();
    expect(await repo.claim(runId, now, now + HOUR)).toMatchObject({ failures: 0, step: RunStep.CHECK });
    expect(await maker.advance(runId)).toBe("done"); // taken
    vi.setSystemTime(now + HOUR + 1);
    expect(await repo.claim(runId, Date.now(), Date.now() + HOUR)).toMatchObject({ failures: 1 });
    expect((await ask("GET", "", cookie)).runs[0]).toMatchObject({ working: true });
  });

  it("every third post promotes the next public offer, and says that it is an ad", async () => {
    const { cookie, persona } = await joinAs("a@example.com");
    const offer = { kind: "affiliate", title: "Lamp", url: "https://shop.example.com/l", shown: true };
    await send("POST", "/api/offers", cookie, offer);
    await send("PUT", "/api/link-page", cookie, { handle: "anna", title: "Anna", published: true });
    const { runs }: AutopilotView = await turnOn(cookie, { times: ["10:00", "18:00"], offerEvery: 3 });
    expect(runs.map((run) => Boolean(run.publication?.offerId))).toEqual([false, false, true, false]);
    expect(runs[2]?.publication?.caption).toMatch(/#ad/i);
    expect(await persona.autopilotReviewService.unapproved()).toHaveLength(4);
  });

  it("the user's own files: a caption from what they show, a yes, and each gets its own day", async () => {
    const { cookie, persona } = await joinAs("a@example.com");
    const { cookie: ben } = await joinAs("b@example.com");
    const ids: string[] = [];
    for (const [index, ext] of ["jpg", "jpg", "mp4"].entries()) {
      vi.setSystemTime(NOW + index * 1000);
      const { id } = await persona.candidatesService.addDirectResult(new Uint8Array(JPEG), ext);
      const added: Response = await send("POST", "/api/autopilot/posts", cookie, { resultId: id });
      expect(await readJson(added)).toEqual({ captionError: null });
    }
    expect(ai.requests.map(({ images, video }) => [images.length, video?.length])).toEqual([
      [1, undefined],
      [1, undefined],
      [0, JPEG.length],
    ]);
    const waiting: AutopilotView = await ask("GET", "?zone=Asia/Ho_Chi_Minh", cookie);
    expect(waiting).toMatchObject({ settings: { enabled: false, timeZone: "Asia/Ho_Chi_Minh" }, runs: [] });
    expect(waiting.posts.map(({ publication, results }) => [publication.platforms, results.length])).toEqual([
      [["moon"], 1],
      [["moon"], 1],
      [["clips", "moon"], 1],
    ]);
    ids.push(...waiting.posts.map(({ publication }) => publication.id));
    expect(await readJson<PipelineCounts>(await send("GET", "/api/counts", cookie))).toMatchObject({ toApprove: 3 });
    expect((await send("POST", `/api/autopilot/posts/${ids[0]}/approve`, ben)).status).toBe(404);

    for (const id of ids)
      expect((await send("POST", `/api/autopilot/posts/${id}/approve?zone=Asia/Ho_Chi_Minh`, cookie)).status).toBe(200);
    // 19:00 in Vietnam, one post a day.
    const planned: AutopilotView = await ask("GET", "", cookie);
    expect(planned.posts.map(({ publication }) => [publication.status, publication.scheduledAt])).toEqual([
      [PublicationStatus.SCHEDULED, at(25, 12)],
      [PublicationStatus.SCHEDULED, at(26, 12)],
      [PublicationStatus.SCHEDULED, at(27, 12)],
    ]);
    // Autopilot leaves the days alone that already have a post.
    expect((await turnOn(cookie)).runs).toEqual([]);
    expect((await turnOn(cookie, { times: ["09:00", "12:00"] })).runs.map((run) => run.slotAt)).toEqual([
      at(25, 9),
      at(26, 9),
    ]);
  });

  it("an added file stays a post when the AI cannot write its caption", async () => {
    const { cookie, persona } = await joinAs("a@example.com");
    const { id } = await persona.candidatesService.addDirectResult(new Uint8Array(JPEG), "jpg");
    ai.failure = new QuotaExhausted("used up");
    const added: Response = await send("POST", "/api/autopilot/posts", cookie, { resultId: id });
    expect(await readJson(added)).toEqual({ captionError: "used up" });
    const { posts }: AutopilotView = await ask("GET", "", cookie);
    expect(posts).toMatchObject([{ publication: { status: PublicationStatus.DRAFT, caption: "" } }]);
  });

  describe("make a post now", () => {
    const now = (cookie: string, body: object = {}): Promise<AutopilotView> =>
      ask("POST", "/now?zone=Asia/Ho_Chi_Minh", cookie, body);

    it("goes from the trends to a post that waits for a yes, while Autopilot is off", async () => {
      const { cookie, persona } = await joinAs("a@example.com");
      feed.accounts.set("bella", [fetched("fresh", { postedAt: NOW - HOUR, likes: 90_000 })]);
      await send("POST", "/api/sources", cookie, { kind: "account", name: "bella" }); // never read so far
      const view: AutopilotView = await now(cookie);
      expect(view.settings).toMatchObject({ enabled: false, timeZone: "Asia/Ho_Chi_Minh" });
      expect(only(view)).toMatchObject({
        manual: true,
        media: "photo",
        status: RunStatus.REVIEW,
        slotAt: at(25, 12), // 19:00 in Vietnam
        watermark: null, // this persona has no watermark tool
        publication: { status: PublicationStatus.DRAFT, caption: "her caption", aiLabel: true, platforms: ["moon"] },
      });
      expect((await persona.sourcesService.list()).every((source) => source.lastFetchedAt !== null)).toBe(true);
      expect((await persona.candidatesService.list())[0]?.postId).toContain("fresh");
      expect(pictures).toHaveLength(1);

      // Another one gets another day, and a click in between is needed for each.
      const second: AutopilotView = await now(cookie, { media: "video" });
      expect(second.runs.map((run) => [run.media, run.status, run.slotAt])).toEqual([
        ["photo", RunStatus.REVIEW, at(25, 12)],
        ["video", RunStatus.REVIEW, at(26, 12)],
      ]);
      expect(await ask("POST", "/run", cookie)).toMatchObject({ runs: [{}, {}] });
      expect(clips).toHaveLength(1);
    });

    it("waits for a yes also when Autopilot may post without one", async () => {
      const { cookie } = await joinAs("a@example.com");
      vi.setSystemTime(at(25, 11.5));
      await turnOn(cookie, { approval: "auto" });
      const { runs }: AutopilotView = await now(cookie);
      expect(runs.map((run) => [run.manual, run.status])).toEqual([
        [false, RunStatus.APPROVED],
        [true, RunStatus.REVIEW],
      ]);
    });

    it("makes one at a time, and goes on after a pause while Autopilot is off", async () => {
      const { cookie } = await joinAs("a@example.com");
      ai.failure = new QuotaExhausted("day limit");
      expect(only(await now(cookie))).toMatchObject({
        status: RunStatus.PREPARING,
        step: RunStep.IDEA,
        error: "AI quota used up: day limit",
      });
      expect((await send("POST", "/api/autopilot/now", cookie, {})).status).toBe(409);
      ai.failure = null;
      expect(only(await ask("POST", "/run", cookie))).toMatchObject({ status: RunStatus.REVIEW, error: null });
      const redone: AutopilotView = await ask(
        "POST",
        `/runs/${only(await ask("GET", "", cookie)).id}/redo`,
        cookie,
        {},
      );
      expect(only(redone)).toMatchObject({ status: RunStatus.REVIEW, manual: true });
    });

    it("says so when there is no trend", async () => {
      feed.accounts.set("tina", []);
      const { cookie } = await joinAs("a@example.com");
      expect(only(await now(cookie))).toMatchObject({
        status: RunStatus.PREPARING,
        error: expect.stringContaining("No new photo in Trends") as string,
      });
    });

    /** Uploads a file made elsewhere for one picture of the idea, as the page does. */
    async function upload(cookie: string, run: AutopilotRunView, type: string, byte: number, slide = 0) {
      const uploaded: Response = await app.request(
        `/api/candidates/${run.candidateId}/results?w=1080&h=1350&slide=${slide}`,
        { method: "POST", headers: { "Content-Type": type, cookie }, body: new Uint8Array([...JPEG, byte]) },
      );
      return (await readJson<{ id: string }>(uploaded)).id;
    }
    async function addOwn(cookie: string, run: AutopilotRunView, type: string, byte: number): Promise<Response> {
      const resultIds: string[] = [await upload(cookie, run, type, byte)];
      return send("POST", `/api/autopilot/runs/${run.id}/media`, cookie, { resultIds });
    }

    describe("without an image AI and a video AI", () => {
      beforeEach(() => {
        runtime.plugins = [
          fakePlugin(
            "studio",
            ["text-ai", "trends", "publish"],
            { textAi: ai, trends: feed, publishers: [everywhere, videosOnly] },
            true,
          ),
        ];
        platform = buildPlatform(testConfig(mkdtempSync(join(tmpdir(), "aip-autopilot-"))), runtime);
        app = makeApp(platform);
      });

      it("waits with the prompt after the idea, and goes on with the user's own picture", async () => {
        const { cookie } = await joinAs("a@example.com");
        const run: AutopilotRunView = only(await now(cookie));
        expect(run).toMatchObject({
          status: RunStatus.PREPARING,
          step: RunStep.IMAGE,
          failures: 0,
          error: expect.stringContaining("Settings → Connections") as string,
          wanted: [{ place: 0, media: "photo", prompt: expect.stringContaining("her outfit") as string }],
        });
        const wrong: Response = await addOwn(cookie, run, "video/mp4", 1);
        expect(wrong.status).toBe(400);
        expect(await wrong.text()).toContain("This post needs a picture.");

        // Their own picture is kept also when the check does not like it: nothing else could be made.
        ai.scores = [{ score: 40, problems: ["six fingers"] }];
        const added: Response = await addOwn(cookie, run, "image/jpeg", 2);
        expect(only(await readJson<AutopilotView>(added))).toMatchObject({
          status: RunStatus.REVIEW,
          score: 40,
          slides: [{ problems: ["six fingers"] }],
          wanted: [],
          error: null,
          publication: { status: PublicationStatus.DRAFT, aiLabel: true, platforms: ["moon"] },
        });
        expect([...ai.checks()[0]!.images[0]!]).toEqual([...JPEG, 2]);
        expect((await addOwn(cookie, run, "image/jpeg", 3)).status).toBe(409); // decided on already
      });

      it("takes the user's own clip for a video", async () => {
        const { cookie } = await joinAs("a@example.com");
        const run: AutopilotRunView = only(await now(cookie, { media: "video" }));
        expect(run).toMatchObject({ step: RunStep.IMAGE, media: "video", status: RunStatus.PREPARING });
        const added: Response = await addOwn(cookie, run, "video/mp4", 4);
        expect(only(await readJson<AutopilotView>(added))).toMatchObject({
          status: RunStatus.REVIEW,
          results: [{ file: expect.stringMatching(/\.mp4$/) as string }],
          publication: { platforms: ["clips", "moon"] },
        });
      });

      it("a carousel: shows what is missing, takes several files at once, and can go without the rest", async () => {
        feed.accounts.set("tina", [carousel("c1", ["IMAGE", "VIDEO", "IMAGE", "IMAGE"])]);
        const { cookie } = await joinAs("a@example.com");
        const run: AutopilotRunView = only(await now(cookie));
        expect(run.wanted.map(({ place, index, media }) => [place, index, media])).toEqual([
          [0, 0, "photo"],
          [1, 1, "video"],
          [2, 2, "photo"],
          [3, 3, "photo"],
        ]);
        expect(run).toMatchObject({ status: RunStatus.PREPARING, step: RunStep.IMAGE, results: [], failures: 0 });
        expect((await send("POST", `/api/autopilot/runs/${run.id}/leave-out`, cookie, {})).status).toBe(409);

        const add = (resultIds: string[]): Response | Promise<Response> =>
          send("POST", `/api/autopilot/runs/${run.id}/media`, cookie, { resultIds });
        expect((await add([])).status).toBe(400);
        const first: string = await upload(cookie, run, "image/jpeg", 1, 0);
        const second: string = await upload(cookie, run, "image/jpeg", 2, 1); // a picture instead of the clip
        const waiting: AutopilotRunView = only(await readJson<AutopilotView>(await add([first, second])));
        expect(waiting).toMatchObject({ status: RunStatus.PREPARING, slide: 2, error: expect.any(String) as string });
        expect(waiting.results.map(({ id }) => id)).toEqual([first, second]);
        expect(waiting.wanted.map(({ place }) => place)).toEqual([2, 3]);
        expect((await add([first])).status).toBe(409); // has its place already

        const third: string = await upload(cookie, run, "video/mp4", 3, 2);
        await add([third]);
        const done: AutopilotRunView = only(await ask("POST", `/runs/${run.id}/leave-out`, cookie, {}));
        expect(done).toMatchObject({
          status: RunStatus.REVIEW,
          wanted: [],
          publication: { resultIds: [first, second, third], aiLabel: true },
        });
      });

      it("stops one that waits, and then another one can be started", async () => {
        const { cookie } = await joinAs("a@example.com");
        const run: AutopilotRunView = only(await now(cookie));
        expect((await ask("POST", `/runs/${run.id}/reject`, cookie)).runs).toHaveLength(0);
        expect(only(await now(cookie)).id).not.toBe(run.id);
      });

      it("never touches a run of another persona", async () => {
        const { cookie } = await joinAs("a@example.com");
        const run: AutopilotRunView = only(await now(cookie));
        const { cookie: other } = await joinAs("b@example.com");
        expect((await send("POST", `/api/autopilot/runs/${run.id}/media`, other, { resultIds: ["x"] })).status).toBe(
          404,
        );
        expect((await send("POST", `/api/autopilot/runs/${run.id}/reject`, other, {})).status).toBe(404);
      });
    });

    describe("with the watermark tool of the owner", () => {
      let clean: Mock<WatermarkCleaner["clean"]>;
      let cookie: string;
      beforeEach(async () => {
        clean = vi.fn<WatermarkCleaner["clean"]>(async () => null);
        runtime.watermark = () => ({
          generalAvailable: false,
          customAvailable: true,
          clean,
          mount: () => undefined,
          prune: async () => undefined,
        });
        await platform.accountService.setOwnerAccount("owner@example.com", "a password");
        const res: Response = await send("POST", "/api/auth/login", "", {
          email: "owner@example.com",
          password: "a password",
        });
        cookie = res.headers.get("set-cookie")!.split(";")[0]!;
        await send("POST", "/api/sources", cookie, { kind: "account", name: "tina" });
      });

      it("takes the mark off before the check, of the first frame and of the clip", async () => {
        clean.mockImplementation(async (name, bytes) => ({
          bytes: new Uint8Array([...bytes, 99]),
          mime: name.endsWith(".mp4") ? "video/mp4" : "image/jpeg",
        }));
        const run: AutopilotRunView = only(await now(cookie, { media: "video" }));
        expect(run).toMatchObject({ status: RunStatus.REVIEW, watermark: "removed", publication: { aiLabel: true } });
        expect([...ai.checks()[0]!.images[0]!]).toEqual([...JPEG, 1, 99]);
        expect([...clips[0]!.firstFrame.bytes]).toEqual([...JPEG, 1, 99]);
        expect([...ai.checks()[1]!.video!]).toEqual([7, 99]);
        expect(files()).toEqual([fileOf(run)]);
      });

      it("a picture without a mark stays as it is, and a tool that fails does not stop the post", async () => {
        expect(only(await now(cookie))).toMatchObject({ status: RunStatus.REVIEW, watermark: "none" });
        clean.mockRejectedValue(new Error("FFmpeg was not found."));
        expect((await now(cookie)).runs[1]).toMatchObject({ status: RunStatus.REVIEW, watermark: "failed" });
      });
    });
  });

  describe("a trend with several pictures", () => {
    beforeEach(() => vi.setSystemTime(at(25, 11.5))); // one free slot, so one post

    it("becomes a carousel: an idea for each slide, all of the same clothes, place and light", async () => {
      feed.accounts.set("tina", [carousel("c1", ["IMAGE", "IMAGE", "IMAGE"])]);
      const { cookie, persona } = await joinAs("a@example.com");
      const run: AutopilotRunView = only(await turnOn(cookie));
      expect(run).toMatchObject({ status: RunStatus.REVIEW, score: 90, publication: { caption: "her caption" } });
      expect(run.slides.map(({ index, media: kind, score }) => [index, kind, score])).toEqual([
        [0, "photo", 90],
        [1, "photo", 90],
        [2, "photo", 90],
      ]);
      expect(run.publication?.resultIds).toEqual(run.results.map(({ id }) => id));
      expect(new Set(run.publication?.resultIds).size).toBe(3);

      const ideas: string[] = ai.requests
        .filter((request) => !request.schema.properties?.score)
        .map(({ text }) => text);
      expect(ideas).toHaveLength(3);
      expect(ideas[0]).toContain("the first of 3");
      expect(ideas[2]).toContain("number 3 of 3");
      expect(ideas[2]).toContain("Keep exactly this outfit: her outfit");
      // The next pictures are made from the first one, which is not one of her references.
      expect(pictures.map(({ references }) => references.map(({ bytes }) => [...bytes]))).toEqual([
        [],
        [[...JPEG, 1]],
        [[...JPEG, 1]],
      ]);
      expect(pictures[1]?.prompt).toContain("exactly the same clothes");

      await ask("POST", `/runs/${run.id}/approve`, cookie);
      vi.setSystemTime(run.slotAt + 60_000);
      await persona.publishingService.publishDue();
      expect(everywhere.requests[0]).toMatchObject({ format: PublicationFormat.CAROUSEL, aiLabel: true });
      expect(everywhere.requests[0]?.media.map(({ kind }) => kind)).toEqual(["image", "image", "image"]);
    });

    it("pictures and clips mixed, only for the networks that take that", async () => {
      feed.accounts.set("tina", [carousel("c1", ["IMAGE", "VIDEO", "IMAGE"])]);
      runtime.plugins = [
        ...(runtime.plugins ?? []),
        fakePlugin(
          "albums",
          ["publish"],
          {
            publishers: [Object.assign(new FakePublisher("albums"), { carouselVideos: false })],
          },
          true,
        ),
      ];
      platform = buildPlatform(testConfig(mkdtempSync(join(tmpdir(), "aip-autopilot-"))), runtime);
      app = makeApp(platform);
      const { cookie } = await joinAs("a@example.com");
      ai.scores = [{ score: 95 }, { score: 90 }, { score: 80, problems: ["soft sound"] }, { score: 90 }];
      const run: AutopilotRunView = only(await ask("POST", "/now", cookie, {}));
      expect(run).toMatchObject({ status: RunStatus.REVIEW, score: 80, publication: { platforms: ["moon"] } });
      expect(run.results.map(({ file }) => file.split(".").at(-1))).toEqual(["jpg", "mp4", "jpg"]);
      expect(run.slides[1]).toMatchObject({ media: "video", score: 80, problems: ["soft sound"] });
      expect(clips).toHaveLength(1);
      expect(pictures.map(({ height }) => height === 1920)).toEqual([false, true, false]);
      expect(pictures[1]?.prompt).toContain("near the middle");
      expect(files()).toHaveLength(3); // the first frame of the clip is gone
    });

    it("has pictures only when the user wants photos, and five slides at most", async () => {
      feed.accounts.set("tina", [
        carousel("c1", ["IMAGE", "VIDEO", "IMAGE", "IMAGE", "IMAGE", "IMAGE", "IMAGE", "IMAGE"]),
      ]);
      const { cookie } = await joinAs("a@example.com");
      const run: AutopilotRunView = only(await turnOn(cookie));
      expect(run.slides.map(({ index }) => index)).toEqual([0, 2, 3, 4, 5]);
      expect(pictures).toHaveLength(5);
      expect(clips).toHaveLength(0);
    });

    it("makes only a weak slide again, and later only the one the user names", async () => {
      feed.accounts.set("tina", [carousel("c1", ["IMAGE", "IMAGE", "IMAGE"])]);
      const { cookie } = await joinAs("a@example.com");
      ai.scores = [{ score: 90 }, { score: 40, problems: ["six fingers"] }, { score: 80 }, { score: 95 }];
      const run: AutopilotRunView = only(await turnOn(cookie));
      expect(run).toMatchObject({ status: RunStatus.REVIEW, score: 80, problems: [] });
      expect(pictures).toHaveLength(4);
      expect(pictures[2]?.prompt).toContain("six fingers");

      expect((await send("POST", `/api/autopilot/runs/${run.id}/redo`, cookie, { slide: 3 })).status).toBe(400);
      const again: AutopilotRunView = only(
        await ask("POST", `/runs/${run.id}/redo`, cookie, { slide: 1, note: "look at the camera" }),
      );
      expect(again.status).toBe(RunStatus.REVIEW);
      expect(pictures).toHaveLength(5);
      expect(pictures[4]?.prompt).toContain("look at the camera");
      const before: string[] = run.results.map(({ id }) => id);
      expect(again.results.map(({ id }, place) => id === before[place])).toEqual([true, false, true]);
      expect(again.publication?.resultIds).toEqual(again.results.map(({ id }) => id));
      expect(files()).toHaveLength(3);

      await ask("POST", `/runs/${run.id}/redo`, cookie, {});
      expect(pictures).toHaveLength(8);
      expect(files()).toHaveLength(3);
    });

    it("keeps the finished slides when the AI has no quota left, and does not pay for them again", async () => {
      feed.accounts.set("tina", [carousel("c1", ["IMAGE", "IMAGE"])]);
      const { cookie } = await joinAs("a@example.com");
      const check = vi.spyOn(ai, "json");
      const json = check.getMockImplementation() ?? FakeTextAi.prototype.json.bind(ai);
      check.mockImplementation(async (request: TextAiRequest) => {
        if (pictures.length === 2) throw new QuotaExhausted("day limit");
        return json(request);
      });
      const run: AutopilotRunView = only(await turnOn(cookie));
      expect(run).toMatchObject({ status: RunStatus.PREPARING, slide: 1, step: RunStep.CHECK, failures: 0 });
      check.mockRestore();
      const done: AutopilotRunView = only(await ask("POST", "/run", cookie));
      expect(done).toMatchObject({ status: RunStatus.REVIEW, slides: [{ resultId: run.results[0]?.id }, {}] });
      expect(pictures).toHaveLength(2);
    });

    it("leaves out a slide whose picture is gone", async () => {
      feed.accounts.set("tina", [carousel("c1", ["IMAGE", "IMAGE", "IMAGE"])]);
      const { cookie } = await joinAs("a@example.com");
      media.broken.add("https://cdn/c1-1.jpg");
      feed.accounts.set("tina", []); // the network does not list the post any more
      const run: AutopilotRunView = only(await turnOn(cookie));
      expect(run).toMatchObject({ status: RunStatus.REVIEW, slides: [{ index: 0 }, { index: 2 }] });
    });

    it("a slide without a good first frame stops the post, and the user goes on without it", async () => {
      feed.accounts.set("tina", [carousel("c1", ["IMAGE", "VIDEO", "IMAGE"])]);
      const { cookie } = await joinAs("a@example.com");
      ai.scores = [{ score: 90 }, { score: 20 }, { score: 30 }, { score: 25 }];
      const run: AutopilotRunView = only(await ask("POST", "/now", cookie, {}));
      expect(run).toMatchObject({ status: RunStatus.FAILED, slide: 1, wanted: [{ place: 1 }, { place: 2 }] });
      const done: AutopilotRunView = only(await ask("POST", `/runs/${run.id}/leave-out`, cookie, {}));
      // One is left: an ordinary photo post.
      expect(done).toMatchObject({ status: RunStatus.REVIEW, publication: { resultIds: [run.results[0]?.id] } });
      expect(files()).toHaveLength(1);
      await ask("POST", `/runs/${run.id}/reject`, cookie);
      expect(files()).toHaveLength(0);
    });
  });

  it("keeps personas apart and forgets old runs", async () => {
    const { cookie: anna, persona } = await joinAs("a@example.com");
    const { cookie: ben } = await joinAs("b@example.com");
    const run: AutopilotRunView = only(await turnOn(anna));
    expect(await ask("GET", "", ben)).toMatchObject({ settings: { enabled: false }, runs: [] });
    for (const action of ["approve", "reject", "redo"])
      expect((await send("POST", `/api/autopilot/runs/${run.id}/${action}`, ben, {})).status).toBe(404);
    expect((await send("PUT", "/api/autopilot/settings", anna, { ...SETTINGS, times: ["9"] })).status).toBe(400);
    vi.setSystemTime(NOW + 100 * DAY);
    await persona.housekeeping();
    expect(await new AutopilotRunRepoImpl(runtime.database, persona.personaId).find(run.id)).toBeNull();
  });
});
