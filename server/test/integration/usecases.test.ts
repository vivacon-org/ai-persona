import type { VideoDownloader } from "@/modules/studio";
import { buildOffersModule, OfferKind, type Offer } from "@/modules/offers";
import { beforeEach, describe, expect, it, vi, type MockInstance } from "vitest";
import { SourcesService, TrendsService, TrendFetcher } from "@/modules/trends";
import { CandidatesService } from "@/modules/studio";
import { PostsService, PostLookup, PublishingService, InsightsService } from "@/modules/publishing";
import { CandidateRepoImpl, ResultRepoImpl, type CandidateRepo, type ResultRepo } from "@/modules/studio";
import { MetricsRepoImpl, PublicationRepoImpl, type PublicationRepo } from "@/modules/publishing";
import {
  PostRepoImpl,
  SourceRepoImpl,
  SourceStatsRepoImpl,
  type PostRepo,
  type SourceRepo,
  type SourceStatsRepo,
} from "@/modules/trends";
import type { InsightsFeed } from "@/modules/publishing";
import type { Database } from "@/modules/shared/infra/persistence/model/database";
import { openNodeSql } from "@/modules/shared/infra/persistence/sqlite-provider";
import { UnansweredError } from "@/modules/shared/domain/valueobject/unanswered-error";
import { metaPostIssues } from "@/plugins/meta/meta-post-rules";
import { FakeAi, FakeClock, FakeFeed, FakePublisher, MemoryStore, fetched, HOUR, persona } from "../support/helpers";
import type { FetchSummary, RankedPost, Post } from "@/modules/trends/index";
import type { Candidate, FlowResult, Idea, CandidateStatus } from "@/modules/studio/index";
import type { MediaItem } from "@/modules/shared/domain/valueobject/media-item";
import type { Publication, MetricsRow } from "@/modules/publishing/index";

async function setup(publicBase: string | null = null) {
  const db: Database = await openNodeSql(":memory:");
  const clock: FakeClock = new FakeClock();
  const { offersService } = buildOffersModule({
    database: db,
    personaId: "owner",
    offerUsage: { publishedPosts: async () => new Map() },
    clock,
  });
  const repos: {
    sources: SourceRepo;
    posts: PostRepo;
    candidates: CandidateRepo;
    results: ResultRepo;
    pubs: PublicationRepo;
  } = {
    sources: new SourceRepoImpl(db, "owner"),
    posts: new PostRepoImpl(db, "owner"),
    candidates: new CandidateRepoImpl(db, "owner"),
    results: new ResultRepoImpl(db, "owner"),
    pubs: new PublicationRepoImpl(db, "owner"),
  };
  const feed: FakeFeed = new FakeFeed();
  const store: MemoryStore = new MemoryStore(publicBase);
  const ai: FakeAi = new FakeAi();
  const ig: FakePublisher = new FakePublisher("instagram");
  const fb: FakePublisher = new FakePublisher("facebook", { ok: false, error: "page token expired" });
  // The real rules of both networks.
  ig.check = metaPostIssues;
  fb.check = metaPostIssues;
  const stats: SourceStatsRepo = new SourceStatsRepoImpl(db, "owner");
  const trendFetch: TrendFetcher = new TrendFetcher({
    sourceRepo: repos.sources,
    postRepo: repos.posts,
    trendFeed: feed,
    clock,
    sourceStatsRepo: stats,
  });
  const lookup: PostLookup = new PostLookup(repos.pubs, repos.results, [ig, fb], offersService);
  const insightCalls: string[] = [];
  const insights: InsightsFeed = {
    platform: "instagram",
    name: "Instagram",
    ready: async () => true,
    metrics: async (id) => (
      insightCalls.push(id),
      { reach: 100, likes: 10, comments: 1, saved: 2, shares: 0, views: null }
    ),
    findMediaId: async () => "found-id",
  };
  /** Downloads nothing until a test says so. */
  const downloads: VideoDownloader = {
    handles: () => false,
    locate: async () => "",
    download: async () => new Uint8Array(),
  };
  return {
    offers: offersService,
    downloads,
    clock,
    feed,
    store,
    ai,
    ig,
    fb,
    repos,
    stats,
    insightCalls,
    sources: new SourcesService(repos.sources, repos.posts, clock),
    trendFetch,
    trends: new TrendsService(repos.sources, repos.posts, clock),
    candidates: new CandidatesService({
      candidateRepo: repos.candidates,
      postRepo: repos.posts,
      resultRepo: repos.results,
      mediaStore: store,
      aiWriter: ai,
      characterProvider: persona,
      postRefresher: trendFetch,
      videoDownloader: downloads,
      clock,
      publicationUsage: {
        usedResultIds: () => repos.pubs.assetIds(),
        pendingResultIds: () => repos.pubs.assetIds({ notStatus: "published" }),
      },
    }),
    posts: new PostsService({
      publicationRepo: repos.pubs,
      resultRepo: repos.results,
      candidateRepo: repos.candidates,
      postRepo: repos.posts,
      aiWriter: ai,
      characterProvider: persona,
      clock,
      postLookupService: lookup,
      publishers: [ig, fb],
      mediaStore: store,
      offersService,
    }),
    publishing: new PublishingService({
      publicationRepo: repos.pubs,
      resultRepo: repos.results,
      mediaStore: store,
      publishers: [ig, fb],
      clock,
      postLookupService: lookup,
    }),
    insights: new InsightsService(repos.pubs, [insights], new MetricsRepoImpl(db, "owner"), clock),
  };
}

describe("trends", () => {
  let t: Awaited<ReturnType<typeof setup>>;
  beforeEach(async () => {
    t = await setup();
    await t.sources.add("account", "https://www.instagram.com/tina/");
    await t.sources.add("hashtag", "#ootd");
  });

  it("fetches all sources, keeps going when one fails, and records the error", async () => {
    t.feed.accounts.set("tina", [fetched("1"), fetched("2")]);
    t.feed.tags.set("ootd", new Error("limit"));
    const s: FetchSummary = await t.trendFetch.fetchAll();
    expect(s).toMatchObject({ sources: 2, posts: 2, newPosts: 2 });
    expect(s.errors).toEqual([{ source: "hashtag:ootd", error: "limit" }]);
    expect((await t.repos.sources.find("hashtag:ootd"))?.lastError).toBe("limit");
  });

  it("snapshots each fetch and ranks by growth", async () => {
    t.feed.accounts.set("tina", [fetched("1", { likes: 100 }), fetched("2", { likes: 100 })]);
    await t.trendFetch.fetchAll();
    t.clock.advance(2 * HOUR);
    t.feed.accounts.set("tina", [fetched("1", { likes: 120 }), fetched("2", { likes: 900 })]);
    const again: FetchSummary = await t.trendFetch.fetchAll();
    expect(again.newPosts).toBe(0);
    const list: RankedPost[] = await t.trends.list();
    expect(list[0]!.id).toBe("2");
    expect(list[0]!.perHour).toBe(400);
  });

  it("ignores posts older than 90 days", async () => {
    t.feed.accounts.set("tina", [fetched("old", { postedAt: t.clock.now() - 100 * 24 * HOUR })]);
    expect((await t.trendFetch.fetchAll()).posts).toBe(0);
  });

  it("pick keeps only the Instagram links: no image is stored", async () => {
    t.feed.accounts.set("tina", [fetched("c", { mediaType: "CAROUSEL_ALBUM", media: carousel })]);
    await t.trendFetch.fetchAll();
    const c: Candidate = await t.candidates.pickFromPost("c", 2);
    expect(c.media).toEqual(carousel);
    expect(c.ideas).toEqual([null, null, null]);
    expect(c.mediaIndex).toBe(2);
    expect(t.store.files.size).toBe(0);
    expect(await t.trends.list()).toEqual([]);
    await expect(t.candidates.pickFromPost("c")).rejects.toThrow("Already picked");
  });

  it("skip hides a post; picked posts cannot be skipped", async () => {
    t.feed.accounts.set("tina", [fetched("1"), fetched("2")]);
    await t.trendFetch.fetchAll();
    await t.trends.setStatus("1", "skipped");
    expect((await t.trends.list()).map((p) => p.id)).toEqual(["2"]);
    await t.candidates.pickFromPost("2");
    await expect(t.trends.setStatus("2", "skipped")).rejects.toThrow();
  });
});

describe("sources", () => {
  it("add is idempotent", async () => {
    const t: Awaited<ReturnType<typeof setup>> = await setup();
    await t.sources.add("account", "@Tina");
    await t.sources.add("account", "tina");
    expect(await t.sources.list()).toHaveLength(1);
  });
});

const carousel: (
  { type: "IMAGE"; url: string; thumbnailUrl: null } | { type: "VIDEO"; url: string; thumbnailUrl: string }
)[] = [
  { type: "IMAGE" as const, url: "https://cdn/a", thumbnailUrl: null },
  { type: "IMAGE" as const, url: "https://cdn/b", thumbnailUrl: null },
  { type: "VIDEO" as const, url: "https://cdn/v.mp4", thumbnailUrl: "https://cdn/vt" },
];

async function goodImage(t: Awaited<ReturnType<typeof setup>>) {
  await t.sources.add("account", "tina");
  t.feed.accounts.set("tina", [fetched("1")]);
  await t.trendFetch.fetchAll();
  const c: Candidate = await t.candidates.pickFromPost("1");
  await t.candidates.writePrompt(c.id, "beach");
  const r: FlowResult = await t.candidates.addResult(c.id, new Uint8Array([1]), "jpg");
  await t.candidates.setResult(r.id, "good");
  return { c, r };
}

describe("accounts first", () => {
  it("ranks account posts higher and fetches accounts more often than hashtags", async () => {
    const t: Awaited<ReturnType<typeof setup>> = await setup();
    await t.sources.add("account", "tina");
    await t.sources.add("hashtag", "ootd");
    // Real boosts: a1 is about 1.2x its usual, h1 about 1.5x. Accounts count 2x, so a1 comes first.
    t.feed.accounts.set("tina", [fetched("a1", { likes: 300 }), fetched("a2", { likes: 200 })]);
    t.feed.tags.set("ootd", [fetched("h1", { likes: 400 }), fetched("h2", { likes: 100 })]);
    await t.trendFetch.fetchAll();
    const list: RankedPost[] = await t.trends.list();
    const ids: string[] = list.map((p) => p.id);
    const boost: (id: string) => number = (id: string) => list.find((p) => p.id === id)!.boost;
    expect(boost("h1")).toBeGreaterThan(boost("a1")); // the hashtag post grows faster...
    expect(ids[0]).toBe("a1"); // ...but the account post is shown first
    expect(ids.at(-1)).toBe("h2");
    expect((await t.trends.list({ sourceId: "kind:hashtag" })).map((p) => p.id).sort()).toEqual(["h1", "h2"]);
    t.clock.advance(HOUR);
    expect(await t.trendFetch.dueSourceIds()).toEqual(["account:tina"]);
    t.clock.advance(2 * HOUR);
    expect((await t.trendFetch.dueSourceIds()).sort()).toEqual(["account:tina", "hashtag:ootd"]);
    await t.trendFetch.fetchAll(undefined, undefined, ["account:tina"]);
    expect(await t.trendFetch.dueSourceIds()).toEqual(["hashtag:ootd"]);
  });
});

describe("setup changes", () => {
  it("pause hides a source's posts, resume shows them, remove deletes them", async () => {
    const t: Awaited<ReturnType<typeof setup>> = await setup();
    await t.sources.add("account", "tina");
    await t.sources.add("hashtag", "ootd");
    t.feed.accounts.set("tina", [fetched("a"), fetched("k")]);
    t.feed.tags.set("ootd", [fetched("h")]);
    await t.trendFetch.fetchAll();
    await t.trends.setStatus("k", "skipped");
    await t.sources.setActive("hashtag:ootd", false);
    expect((await t.trends.list()).map((p) => p.id)).toEqual(["a"]);
    await t.sources.setActive("hashtag:ootd", true);
    expect((await t.trends.list()).map((p) => p.id).sort()).toEqual(["a", "h"]);
    expect(await t.sources.remove("account:tina")).toEqual({ removedPosts: 1 });
    expect(await t.repos.posts.find("a")).toBeNull();
    expect((await t.repos.posts.find("k"))?.status).toBe("skipped");
    expect((await t.trends.list()).map((p) => p.id)).toEqual(["h"]);
  });
});

describe("start fresh", () => {
  it("clears waiting posts but keeps picked and skipped ones", async () => {
    const t: Awaited<ReturnType<typeof setup>> = await setup();
    await t.sources.add("account", "tina");
    t.feed.accounts.set("tina", [fetched("a"), fetched("b"), fetched("c")]);
    await t.trendFetch.fetchAll();
    await t.candidates.pickFromPost("a");
    await t.trends.setStatus("b", "skipped");
    expect(await t.trendFetch.clear()).toEqual({ removed: 1 });
    expect(await t.repos.posts.find("a")).not.toBeNull();
    expect((await t.repos.posts.find("b"))?.status).toBe("skipped");
    expect(await t.repos.posts.find("c")).toBeNull();
    await t.trendFetch.fetchAll();
    expect((await t.trends.list()).map((p) => p.id)).toEqual(["c"]);
  });
});

describe("load more", () => {
  it("hashtags come 8 at a time; load more gets the next page until Meta has no more", async () => {
    const t: Awaited<ReturnType<typeof setup>> = await setup();
    await t.sources.add("hashtag", "ootd");
    t.feed.tags.set(
      "ootd",
      Array.from({ length: 23 }, (_, i) => fetched("p" + i)),
    );
    expect((await t.trendFetch.fetchAll()).posts).toBe(8);
    expect(await t.trendFetch.loadMore()).toEqual({ newPosts: 8, hasMore: true });
    expect(await t.trendFetch.loadMore("hashtag:ootd")).toEqual({ newPosts: 7, hasMore: false });
    expect(await t.trendFetch.loadMore()).toEqual({ newPosts: 0, hasMore: false });
    expect(await t.trends.list()).toHaveLength(23);
    // A normal fetch starts again from page 1, so load more works again.
    await t.trendFetch.fetchAll();
    expect((await t.trendFetch.loadMore()).hasMore).toBe(true);
  });

  it("filters multiple sources and supports 60-day and 90-day trend windows", async () => {
    const t: Awaited<ReturnType<typeof setup>> = await setup();
    const day = 86_400_000;
    await t.sources.add("account", "anna");
    await t.sources.add("account", "bella");
    await t.sources.add("account", "clara");
    t.feed.accounts.set("anna", [
      fetched("anna-5d", { postedAt: t.clock.now() - 5 * day }),
      fetched("anna-75d", { postedAt: t.clock.now() - 75 * day }),
    ]);
    t.feed.accounts.set("bella", [fetched("bella-50d", { postedAt: t.clock.now() - 50 * day })]);
    t.feed.accounts.set("clara", [fetched("clara-3d", { postedAt: t.clock.now() - 3 * day })]);

    await t.trendFetch.fetchAll();
    const multi = await t.trends.list({ sourceIds: ["account:anna", "account:bella"], maxAgeDays: 90 });
    expect(multi.map((p) => p.id).sort()).toEqual(["anna-5d", "anna-75d", "bella-50d"]);
    const sixty = await t.trends.list({ sourceIds: ["account:anna", "account:bella"], maxAgeDays: 60 });
    expect(sixty.map((p) => p.id).sort()).toEqual(["anna-5d", "bella-50d"]);
  });
});

describe("candidates and results", () => {
  it("replaces only the selected Studio file, preserving review and rejecting stale output", async () => {
    const t: Awaited<ReturnType<typeof setup>> = await setup();
    await t.sources.add("account", "tina");
    t.feed.accounts.set("tina", [fetched("c")]);
    await t.trendFetch.fetchAll();
    const c: Candidate = await t.candidates.pickFromPost("c", 0);
    const result: FlowResult = await t.candidates.addResult(c.id, new Uint8Array([1]), "jpg");
    const other: FlowResult = await t.candidates.addResult(c.id, new Uint8Array([2]), "jpg");
    await t.candidates.setResult(result.id, "good");
    const clean: Uint8Array = new Uint8Array([3, 4]);
    await expect(t.candidates.replaceResultMedia(result.id, result.file, clean, "video/mp4")).rejects.toThrow(
      /matching/,
    );
    await t.candidates.replaceResultMedia(result.id, result.file, clean, "image/png");
    const results = (await t.candidates.list())[0]!.results;
    const replaced = results.find((entry) => entry.id === result.id)!;
    expect(replaced).toMatchObject({ bytes: 2, status: "good", file: expect.stringMatching(/\.png$/) });
    expect(await t.candidates.readMedia(replaced.file)).toEqual(clean);
    expect(results.find((entry) => entry.id === other.id)?.file).toBe(other.file);
    await expect(t.candidates.replaceResultMedia(result.id, result.file, clean, "image/png")).rejects.toThrow(
      /changed/,
    );
  });

  it("preserves review progress without returning discarded results", async () => {
    const t: Awaited<ReturnType<typeof setup>> = await setup();
    await t.sources.add("account", "tina");
    t.feed.accounts.set("tina", [fetched("c")]);
    await t.trendFetch.fetchAll();
    const c: Candidate = await t.candidates.pickFromPost("c", 0);
    await t.candidates.writePrompt(c.id);
    expect((await t.candidates.list())[0]?.hasDiscardedResults).toBe(false);
    const result: FlowResult = await t.candidates.addResult(c.id, new Uint8Array([1]), "jpg");
    await t.candidates.setResult(result.id, "discarded");
    expect((await t.candidates.list())[0]).toMatchObject({ results: [], hasDiscardedResults: true });
  });

  it("keeps one prompt per image; switching images switches the prompt", async () => {
    const t: Awaited<ReturnType<typeof setup>> = await setup();
    await t.sources.add("account", "tina");
    t.feed.accounts.set("tina", [fetched("c", { mediaType: "CAROUSEL_ALBUM", media: carousel })]);
    await t.trendFetch.fetchAll();
    const c: Candidate = await t.candidates.pickFromPost("c", 0);
    const a: Candidate = await t.candidates.writePrompt(c.id);
    expect(a.ideas[0]?.prompt).toContain("Celine");
    expect(a.ideas[1]).toBeNull();
    await t.candidates.update(c.id, { mediaIndex: 1 });
    await expect(t.candidates.update(c.id, { prompt: "x" })).rejects.toThrow("first");
    await t.candidates.writePrompt(c.id);
    const edited: {
      mediaIndex: number;
      ideas: (Idea | null)[];
      id: string;
      postId: string;
      media: MediaItem[];
      status: `${CandidateStatus}`;
      error: string | null;
      createdAt: number;
    } = await t.candidates.update(c.id, { prompt: "my own prompt" });
    expect(edited.ideas[1]?.prompt).toBe("my own prompt");
    expect(edited.ideas[0]?.draft?.caption).toBe("Golden hour");
    expect(edited.ideas[1]?.draft?.caption).toBe("Golden hour 2");
    // The third item is a Reel: its prompt is a video prompt, and the AI is told so.
    await t.candidates.update(c.id, { mediaIndex: 2 });
    const v: Candidate = await t.candidates.writePrompt(c.id);
    expect(t.ai.kinds).toEqual(["image", "image", "video"]);
    expect(v.ideas[2]).toMatchObject({ kind: "video" });
    expect(v.ideas[2]?.prompt).toContain("Instagram Reel");
    expect(v.ideas[0]?.kind).toBe("image");
    await t.candidates.update(c.id, { mediaIndex: 1 });
    // A Flow image uploaded while image 2 is shown gets image 2's caption in Publish.
    const r: FlowResult = await t.candidates.addResult(c.id, new Uint8Array([1]), "jpg");
    expect(r.mediaIndex).toBe(1);
    await t.candidates.setResult(r.id, "good");
    expect((await t.posts.create([r.id])).caption).toBe("Golden hour 2");
    expect(t.ai.calls).toHaveLength(3); // the three prompts above; creating the post made no AI call
  });

  it("gets a fresh link from Meta when the Instagram link has expired", async () => {
    const t: Awaited<ReturnType<typeof setup>> = await setup();
    await t.sources.add("account", "tina");
    t.feed.accounts.set("tina", [fetched("c", { mediaType: "CAROUSEL_ALBUM", media: carousel })]);
    await t.trendFetch.fetchAll();
    const c: Candidate = await t.candidates.pickFromPost("c", 0);
    t.store.broken.add("https://cdn/a");
    const fresh: (
      { type: "IMAGE"; url: string; thumbnailUrl: null } | { type: "VIDEO"; url: string; thumbnailUrl: string }
    )[] = [{ type: "IMAGE" as const, url: "https://cdn/a2", thumbnailUrl: null }, ...carousel.slice(1)];
    t.feed.accounts.set("tina", [fetched("c", { mediaType: "CAROUSEL_ALBUM", media: fresh })]);
    const done: Candidate = await t.candidates.writePrompt(c.id);
    expect(done.media[0]!.url).toBe("https://cdn/a2");
    t.feed.accounts.set("tina", []);
    t.store.broken.add("https://cdn/a2");
    await expect(t.candidates.writePrompt(c.id)).rejects.toThrow("expired");
  });

  it("writes a prompt with the note and the original caption, and marks done on Good enough", async () => {
    const t: Awaited<ReturnType<typeof setup>> = await setup();
    const {
      c,
      r,
    }: {
      c: Candidate;
      r: FlowResult;
    } = await goodImage(t);
    expect(t.ai.calls[0]).toContain("beach");
    expect(t.ai.calls[0]).toContain("Original caption: hi #ootd");
    const list: {
      post: Post | null;
      results: FlowResult[];
      id: string;
      postId: string;
      mediaIndex: number;
      media: MediaItem[];
      ideas: (Idea | null)[];
      status: `${CandidateStatus}`;
      error: string | null;
      createdAt: number;
    }[] = await t.candidates.list();
    expect(list[0]!.ideas[0]?.prompt).toContain("Celine Melita (my saved character)");
    expect(list[0]!.status).toBe("done");
    expect(list[0]!.results.map((x) => x.id)).toEqual([r.id]);
    expect(r.file).toBe(`results/${r.id}.jpg`);
    await expect(t.candidates.addResult(c.id, new Uint8Array(), "gif")).rejects.toThrow("PNG");
  });
});

describe("publishing", () => {
  it("prefills the post from the prompt call: one AI call per post", async () => {
    const t: Awaited<ReturnType<typeof setup>> = await setup();
    const {
      r,
    }: {
      c: Candidate;
      r: FlowResult;
    } = await goodImage(t);
    const p: Publication = await t.posts.create([r.id]);
    expect(p).toMatchObject({ caption: "Golden hour", hashtags: ["sunset", "ootd"], altText: "A woman at sunset" });
    expect(t.ai.calls).toHaveLength(1);
    const orig: Publication = await t.posts.fill(p.id, "original");
    expect(orig).toMatchObject({ caption: "hi", hashtags: ["ootd"] });
    expect((await t.posts.fill(p.id, "draft")).caption).toBe("Golden hour");
    expect(t.ai.calls).toHaveLength(1);
  });

  it("manual flow: new AI caption on request, mark posted", async () => {
    const t: Awaited<ReturnType<typeof setup>> = await setup();
    const {
      r,
    }: {
      c: Candidate;
      r: FlowResult;
    } = await goodImage(t);
    const p: Publication = await t.posts.create([r.id]);
    const drafted: Publication = await t.posts.draftCaption(p.id);
    expect(drafted.hashtags).toEqual(["beach", "summer"]);
    expect(t.ai.calls).toEqual([expect.stringContaining("brief:"), "caption"]);
    await expect(t.publishing.submit(p.id, "now", null)).rejects.toThrow("public link");
    const done: Publication = await t.publishing.markPosted(p.id, "https://instagram.com/p/abc");
    expect(done.status).toBe("published");
    await expect(t.posts.update(p.id, { caption: "x" })).rejects.toThrow("published");
  });

  it("writes a caption for the offer of the post: honest facts only, and always marked as an ad", async () => {
    const t: Awaited<ReturnType<typeof setup>> = await setup("https://media.example");
    const { r } = await goodImage(t);
    const p: Publication = await t.posts.create([r.id]);
    const offer: Offer = await t.offers.create({
      kind: OfferKind.AFFILIATE,
      title: "Desk lamp",
      url: "https://shop.example.com/lamp",
      details: "Warm light, three levels",
      code: "ANNA10",
      shown: true,
    });
    await t.posts.update(p.id, { offerId: offer.id });
    const drafted: Publication = await t.posts.draftCaption(p.id, "keep it short");
    expect(drafted.caption).toBe("#ad Sunny day"); // the AI forgot the disclosure
    const [note = ""] = t.ai.captionNotes;
    for (const part of [
      "keep it short",
      "Desk lamp",
      "Warm light, three levels",
      "ANNA10",
      "Never invent",
      "link is in the bio",
    ])
      expect(note).toContain(part);
    // The labels reach the network.
    await t.publishing.submit(p.id, "now", null);
    expect(t.ig.requests[0]).toMatchObject({ aiLabel: true, paidPartnership: false });
    expect((await t.repos.pubs.publishedByOffer()).get(offer.id)).toBe(1);
  });

  it("validates images, caption length and collaborators", async () => {
    const t: Awaited<ReturnType<typeof setup>> = await setup();
    const {
      r,
    }: {
      c: Candidate;
      r: FlowResult;
    } = await goodImage(t);
    await expect(t.posts.create([])).rejects.toThrow("1 to 10");
    await expect(t.posts.create([r.id, r.id])).rejects.toThrow("twice");
    const p: Publication = await t.posts.create([r.id]);
    await expect(t.posts.update(p.id, { caption: "x".repeat(2201) })).rejects.toThrow("2200");
    await expect(t.posts.update(p.id, { collaborators: ["a", "b", "c", "d"] })).rejects.toThrow("3");
  });

  it("scheduled posts are published by publishDue; one failing platform marks the post failed", async () => {
    const t: Awaited<ReturnType<typeof setup>> = await setup("https://media.example");
    const {
      r,
    }: {
      c: Candidate;
      r: FlowResult;
    } = await goodImage(t);
    const p: Publication = await t.posts.create([r.id]);
    await t.posts.update(p.id, { caption: "Hello", hashtags: ["a"], platforms: ["instagram", "facebook"] });
    await expect(t.publishing.submit(p.id, "schedule", t.clock.now())).rejects.toThrow("1 minute");
    await t.publishing.submit(p.id, "schedule", t.clock.now() + HOUR);
    expect(await t.publishing.publishDue()).toBe(0);
    t.clock.advance(HOUR);
    expect(await t.publishing.publishDue()).toBe(1);
    expect(t.ig.requests[0]).toMatchObject({
      media: [{ url: `https://media.example/results/${r.id}.jpg`, kind: "image" }],
      caption: "Hello\n\n#a",
    });
    const after: Publication = (await t.posts.list())[0]!;
    expect(after.status).toBe("failed");
    expect(after.results.find((x) => x.platform === "facebook")?.error).toBe("page token expired");
  });

  it("post now succeeds when every platform succeeds", async () => {
    const t: Awaited<ReturnType<typeof setup>> = await setup("https://media.example");
    const {
      r,
    }: {
      c: Candidate;
      r: FlowResult;
    } = await goodImage(t);
    const p: Publication = await t.posts.create([r.id]);
    const done: Publication = await t.publishing.submit(p.id, "now", null);
    expect(done.status).toBe("published");
    expect(done.results[0]!.permalink).toBe("https://instagram.com/p/x");
  });

  it("only one concurrent submit claims the same publication", async () => {
    const t: Awaited<ReturnType<typeof setup>> = await setup("https://media.example");
    const {
      r,
    }: {
      c: Candidate;
      r: FlowResult;
    } = await goodImage(t);
    const post: Publication = await t.posts.create([r.id]);
    const outcomes: [PromiseSettledResult<Publication>, PromiseSettledResult<Publication>] = await Promise.allSettled([
      t.publishing.submit(post.id, "now", null),
      t.publishing.submit(post.id, "now", null),
    ]);
    expect(outcomes.filter((outcome) => outcome.status === "fulfilled")).toHaveLength(1);
    expect(t.ig.requests).toHaveLength(1);
  });

  it("a retry after a partial failure only posts to the platform that failed (no double post)", async () => {
    const t: Awaited<ReturnType<typeof setup>> = await setup("https://media.example");
    const {
      r,
    }: {
      c: Candidate;
      r: FlowResult;
    } = await goodImage(t);
    const p: Publication = await t.posts.create([r.id]);
    await t.posts.update(p.id, { caption: "Hi #aigenerated", platforms: ["instagram", "facebook"] });
    expect((await t.publishing.submit(p.id, "now", null)).status).toBe("failed");
    t.fb.result = {};
    const retry: Publication = await t.publishing.submit(p.id, "now", null);
    expect(retry.status).toBe("published");
    expect(t.ig.requests).toHaveLength(1);
    expect(t.fb.requests).toHaveLength(2);
  });

  it("never sends a post again whose answer got lost, until the user says that it is not online", async () => {
    const t: Awaited<ReturnType<typeof setup>> = await setup("https://media.example");
    const { r } = await goodImage(t);
    const draft: Publication = await t.posts.create([r.id]);
    await t.posts.update(draft.id, { caption: "Hi", platforms: ["instagram", "facebook"] });
    t.fb.result = {};
    const send = t.ig.publish.bind(t.ig);
    t.ig.publish = async (request) => {
      await send(request);
      throw new UnansweredError("Instagram");
    };
    const sent: Publication = await t.publishing.submit(draft.id, "now", null);
    expect(sent.status).toBe("failed");
    const stored: Publication | null = await t.repos.pubs.find(draft.id);
    expect(stored?.results.find((result) => result.platform === "instagram")).toMatchObject({
      ok: false,
      unconfirmed: true,
    });
    for (const mode of ["now", "schedule"] as const)
      await expect(t.publishing.submit(draft.id, mode, t.clock.now() + HOUR)).rejects.toThrow(
        "Say first whether this post is already online on Instagram.",
      );
    expect(t.ig.requests).toHaveLength(1);

    // Not online: it can be sent again, to that network only.
    t.ig.publish = send;
    const settled: Publication = await t.publishing.settle(draft.id, "instagram", false);
    expect(settled.status).toBe("failed");
    await expect(t.publishing.settle(draft.id, "instagram", true)).rejects.toThrow("nothing to say");
    expect((await t.publishing.submit(draft.id, "now", null)).status).toBe("published");
    expect(t.ig.requests).toHaveLength(2);
    expect(t.fb.requests).toHaveLength(1);
  });

  it("leaves out a network that failed once the user takes it off, but not one where the post may be online", async () => {
    const t: Awaited<ReturnType<typeof setup>> = await setup("https://media.example");
    const { r } = await goodImage(t);
    const draft: Publication = await t.posts.create([r.id]);
    await t.posts.update(draft.id, { platforms: ["instagram", "facebook"] });
    const send = t.ig.publish.bind(t.ig);
    t.ig.publish = async () => {
      throw new UnansweredError("Instagram");
    };
    await t.publishing.submit(draft.id, "now", null); // Facebook fails for good, Instagram's answer is lost
    expect(t.fb.requests).toHaveLength(1);
    await t.posts.update(draft.id, { platforms: ["instagram"] });
    expect((await t.repos.pubs.find(draft.id))?.platforms).toEqual(["instagram"]);
    expect((await t.posts.update(draft.id, { platforms: ["facebook"] })).platforms).toEqual(["facebook", "instagram"]);
    await t.posts.update(draft.id, { platforms: ["instagram"] });
    await t.publishing.settle(draft.id, "instagram", false);
    t.ig.publish = send;
    expect((await t.publishing.submit(draft.id, "now", null)).status).toBe("published");
    expect(t.fb.requests).toHaveLength(1);
  });

  it("counts a post as published from when it was sent, once the user has seen it online", async () => {
    const t: Awaited<ReturnType<typeof setup>> = await setup("https://media.example");
    const { r } = await goodImage(t);
    const draft: Publication = await t.posts.create([r.id]);
    t.ig.publish = async () => {
      throw new UnansweredError("Instagram");
    };
    const sentAt: number = t.clock.now();
    await t.publishing.submit(draft.id, "now", null);
    t.clock.advance(HOUR);
    const settled: Publication = await t.publishing.settle(draft.id, "instagram", true);
    expect(settled).toMatchObject({ status: "published", publishedAt: sentAt });
    expect(settled.results).toEqual([{ platform: "instagram", ok: true }]);
  });

  it("asks only about the network it was posting to when the app stopped", async () => {
    const t: Awaited<ReturnType<typeof setup>> = await setup("https://media.example");
    const { r } = await goodImage(t);
    const draft: Publication = await t.posts.create([r.id]);
    await t.repos.pubs.save({
      ...draft,
      platforms: ["facebook", "instagram", "youtube"],
      status: "publishing",
      results: [{ platform: "facebook", ok: true, id: "f1" }],
      updatedAt: t.clock.now(),
    });
    t.clock.advance(20 * 60_000);
    await t.publishing.publishDue();
    const freed: Publication | null = await t.repos.pubs.find(draft.id);
    expect(freed?.status).toBe("failed");
    expect(freed?.results.map(({ platform, ok, unconfirmed }) => [platform, ok, !!unconfirmed])).toEqual([
      ["facebook", true, false],
      ["instagram", false, true],
      ["youtube", false, false],
    ]);
  });

  it("frees a post stuck in publishing, and marks an impossible scheduled post failed", async () => {
    const t: Awaited<ReturnType<typeof setup>> = await setup("https://media.example");
    const {
      r,
    }: {
      c: Candidate;
      r: FlowResult;
    } = await goodImage(t);
    const p: Publication = await t.posts.create([r.id]);
    await t.repos.pubs.save({ ...p, status: "publishing", updatedAt: t.clock.now() });
    t.clock.advance(20 * 60_000);
    const listAll: MockInstance = vi.spyOn(t.repos.pubs, "list");
    await t.publishing.publishDue();
    expect(listAll).not.toHaveBeenCalled(); // targeted queries only: publications are kept forever
    listAll.mockRestore();
    const freed: Publication | null = await t.repos.pubs.find(p.id);
    expect(freed?.status).toBe("failed");
    expect(freed?.results.map((result) => result.error)).toEqual([
      "Stopped while publishing. Check the networks before you retry.",
    ]);

    const s: Publication = await t.posts.create([r.id]);
    await t.publishing.submit(s.id, "schedule", t.clock.now() + HOUR);
    await t.repos.results.save({ ...(await t.repos.results.find(r.id))!, file: "results/x.png" }); // not possible any more
    t.clock.advance(HOUR);
    await t.publishing.publishDue();
    const after: Publication | null = await t.repos.pubs.find(s.id);
    expect(after?.status).toBe("failed");
    expect(after?.results[0]!.error).toContain("JPEG");
  });

  it("checks before posting: format, shape, reused image, AI label", async () => {
    const t: Awaited<ReturnType<typeof setup>> = await setup("https://media.example");
    const {
      r,
    }: {
      c: Candidate;
      r: FlowResult;
    } = await goodImage(t);
    await t.repos.results.save({
      ...(await t.repos.results.find(r.id))!,
      file: "results/a.png",
      width: 1000,
      height: 2000,
    });
    const p: Publication = await t.posts.create([r.id]);
    const texts: string = (await t.posts.check(p.id)).map((x) => x.level + ": " + x.text).join("\n");
    expect(texts).toContain("error: The image is not a JPEG");
    expect(texts).toContain("1000×2000");
    expect(texts).not.toContain("AI label"); // on unless the user turns it off
    await t.posts.update(p.id, { aiLabel: false });
    expect((await t.posts.check(p.id)).map((x) => x.text).join()).toContain("The AI label is off");
    await expect(t.publishing.submit(p.id, "now", null)).rejects.toThrow("JPEG");
    // manual posting is never blocked
    expect((await t.publishing.submit(p.id, "manual", null)).mode).toBe("manual");
  });

  it("reads insights 1 h, 1 day, 3 days and 7 days after posting", async () => {
    const t: Awaited<ReturnType<typeof setup>> = await setup("https://media.example");
    const {
      r,
    }: {
      c: Candidate;
      r: FlowResult;
    } = await goodImage(t);
    const p: Publication = await t.posts.create([r.id]);
    await t.publishing.markPosted(p.id, "https://instagram.com/p/abc");
    expect(await t.insights.collectMetrics()).toBe(0);
    t.clock.advance(HOUR);
    expect(await t.insights.collectMetrics()).toBe(1);
    expect(await t.insights.collectMetrics()).toBe(0); // next one at 24 h
    t.clock.advance(23 * HOUR);
    expect(await t.insights.collectMetrics()).toBe(1);
    t.clock.advance(200 * HOUR); // app was off: the 3-day and 7-day checks are both late, one reading covers them
    expect(await t.insights.collectMetrics()).toBe(1);
    expect(await t.insights.collectMetrics()).toBe(0);
    const rows: MetricsRow[] = await t.insights.listMetrics();
    expect(rows).toHaveLength(3);
    expect(rows[0]).toMatchObject({ mediaId: "found-id", reach: 100, likes: 10 });
  });
});

describe("variety and growth", () => {
  it("tells the AI which outfits were used lately when it makes an original, never for a remake", async () => {
    const t: Awaited<ReturnType<typeof setup>> = await setup();
    await t.sources.add("account", "tina");
    t.feed.accounts.set("tina", [fetched("1"), fetched("2")]);
    await t.trendFetch.fetchAll();
    const a: Candidate = await t.candidates.pickFromPost("1");
    await t.candidates.writePrompt(a.id, "");
    const b: Candidate = await t.candidates.pickFromPost("2");
    await t.candidates.writePrompt(b.id, "", { original: true });
    expect(t.ai.calls.at(-1)).toContain("Recent posts already used these");
    await t.candidates.writePrompt(b.id, "");
    expect(t.ai.calls.at(-1)).not.toContain("Recent posts");
    expect(t.ai.goals).toEqual(["remake", "original", "remake"]);
  });

  it("saves followers of watched accounts and shows growth", async () => {
    const t: Awaited<ReturnType<typeof setup>> = await setup();
    await t.sources.add("account", "tina");
    await t.trendFetch.fetchAll();
    t.clock.advance(25 * HOUR);
    await t.trendFetch.fetchAll();
    const g: { sourceId: string; followers: number; before: number | null; beforeAt: number | null }[] =
      await t.stats.growth(t.clock.now() - 7 * 24 * HOUR);
    expect(g).toEqual([expect.objectContaining({ sourceId: "account:tina", followers: 1000, before: 1000 })]);
  });

  it("Refresh skips sources read in the last 15 min; a busy Meta reads accounts only", async () => {
    const t: Awaited<ReturnType<typeof setup>> = await setup();
    await t.sources.add("account", "tina");
    await t.sources.add("hashtag", "#ootd");
    expect(await t.trendFetch.fetchPlan("refresh")).toHaveLength(2);
    t.feed.nearLimit = true;
    expect(await t.trendFetch.fetchPlan("refresh")).toEqual(["account:tina"]);
    t.feed.nearLimit = false;
    await t.trendFetch.fetchAll();
    t.clock.advance(5 * 60_000);
    expect(await t.trendFetch.fetchPlan("refresh")).toEqual([]);
    expect(await t.trendFetch.fetchPlan("all")).toHaveLength(2);
    t.clock.advance(15 * 60_000);
    expect(await t.trendFetch.fetchPlan("refresh")).toHaveLength(2);
  });

  it("a source fetched 59 minutes ago is already due for the hourly cron", async () => {
    const t: Awaited<ReturnType<typeof setup>> = await setup();
    await t.sources.add("account", "tina");
    await t.trendFetch.fetchAll();
    t.clock.advance(59 * 60_000);
    expect(await t.trendFetch.dueSourceIds()).toEqual(["account:tina"]);
  });

  describe("the reference of a Reel prompt", () => {
    const reel = (url: string | null): MediaItem => ({ type: "VIDEO", url, thumbnailUrl: "https://cdn/cover.jpg" });
    const text = (t: Awaited<ReturnType<typeof setup>>): string =>
      t.ai.references
        .map((seen) => {
          return new TextDecoder().decode(seen.type === "video" ? seen.video : seen.bytes);
        })
        .at(-1) ?? "";
    async function pick(url: string | null) {
      const t: Awaited<ReturnType<typeof setup>> = await setup();
      t.feed.accounts.set("tina", [fetched("reel1", { mediaType: "VIDEO", media: [reel(url)] })]);
      await t.sources.add("account", "tina");
      await t.trendFetch.fetchAll();
      return { t, c: await t.candidates.pickFromPost("reel1") };
    }

    it("is the whole video, which is never stored", async () => {
      const { t, c } = await pick("https://cdn/reel1.mp4");
      const prompted: Candidate = await t.candidates.writePrompt(c.id, "sunset");
      expect(prompted.ideas[0]?.kind).toBe("video");
      expect(t.ai.kinds).toEqual(["video"]);
      expect(text(t)).toBe("https://cdn/reel1.mp4");
      expect(t.store.files.size).toBe(0);
    });

    it("is read from a fresh link when the old one expired", async () => {
      const { t, c } = await pick("https://cdn/old.mp4");
      t.store.broken.add("https://cdn/old.mp4");
      t.feed.accounts.set("tina", [fetched("reel1", { mediaType: "VIDEO", media: [reel("https://cdn/new.mp4")] })]);
      const prompted: Candidate = await t.candidates.writePrompt(c.id);
      expect(text(t)).toBe("https://cdn/new.mp4");
      expect(prompted.media[0]?.url).toBe("https://cdn/new.mp4");
    });

    it("is the cover, marked as such, when Instagram shares no video", async () => {
      const { t, c } = await pick(null);
      await t.candidates.writePrompt(c.id);
      expect(t.ai.kinds).toEqual(["cover"]);
      expect(text(t)).toBe("https://cdn/cover.jpg");
    });

    it("is the user's own file when one was added, deleted after use; another idea's file is refused", async () => {
      const { t, c } = await pick(null);
      const { key }: { key: string } = await t.candidates.addReferenceVideo(c.id, new TextEncoder().encode("mine"));
      await t.candidates.writePrompt(c.id, "", { videoKey: key });
      expect(t.ai.kinds).toEqual(["video"]);
      expect(text(t)).toBe("mine");
      expect(t.store.files.size).toBe(0);
      await expect(t.candidates.writePrompt(c.id, "", { videoKey: "frames/other/x.mp4" })).rejects.toThrow("belong");
      await expect(t.candidates.writePrompt(c.id, "", { videoKey: key })).rejects.toThrow("Add it again");
    });

    it("is a public link the user pasted, kept for the next rewrite", async () => {
      const { t, c } = await pick(null);
      const link = "https://short.test/1";
      t.downloads.handles = (asked) => asked === link;
      t.downloads.download = async (asked) => new TextEncoder().encode(`clip of ${asked}`);
      const prompted: Candidate = await t.candidates.writePrompt(c.id, "", { videoUrl: link });
      expect(t.ai.kinds).toEqual(["video"]);
      expect(text(t)).toBe(`clip of ${link}`);
      expect(prompted.ideas[0]?.brief.videoUrl).toBe(link);
      await expect(t.candidates.writePrompt(c.id, "", { videoUrl: "file:///etc/passwd" })).rejects.toThrow("https://");
      for (const videoUrl of ["https://youtube.com/shorts/abcdefghijk", "https://www.tiktok.com/@a/video/1"])
        await expect(t.candidates.writePrompt(c.id, "", { videoUrl })).rejects.toThrow("not supported");
      expect(t.ai.kinds).toHaveLength(1);
    });

    it("is downloaded from the public post when Instagram shares no video; the cover when that fails", async () => {
      const { t, c } = await pick(null);
      const { permalink } = (await t.repos.posts.find("reel1"))!;
      const asked: string[] = [];
      t.downloads.handles = () => true;
      t.downloads.download = async (link) => (asked.push(link), new TextEncoder().encode("downloaded"));
      await t.candidates.writePrompt(c.id);
      expect(t.ai.kinds).toEqual(["video"]);
      expect(text(t)).toBe("downloaded");
      expect(t.store.files.size).toBe(0);
      await t.candidates.writePrompt(c.id, "", { videoUrl: "https://short.test/1" });
      expect(asked).toEqual([permalink, "https://short.test/1"]);
      t.downloads.download = () => Promise.reject(new Error("refused"));
      await t.candidates.writePrompt(c.id);
      expect(t.ai.kinds.at(-1)).toBe("cover");
      await expect(t.candidates.writePrompt(c.id, "", { videoUrl: "https://short.test/1" })).rejects.toThrow("refused");
    });

    it("can be played from the public post, when it is one video a service can find", async () => {
      const { t } = await pick(null);
      await expect(t.candidates.videoAddress("reel1")).rejects.toThrow("cannot be shown");
      const { permalink } = (await t.repos.posts.find("reel1"))!;
      t.downloads.handles = (link) => link === permalink;
      t.downloads.locate = async (link) => `https://cdn/found.mp4?of=${link}`;
      expect(await t.candidates.videoAddress("reel1")).toBe(`https://cdn/found.mp4?of=${permalink}`);
      expect((await t.repos.posts.find("reel1"))!.media[0]!.url).toBeNull(); // it expires, so it is not saved
      await expect(t.candidates.videoAddress("nope")).rejects.toThrow("not found");
      t.feed.accounts.set("tina", [fetched("set", { mediaType: "CAROUSEL_ALBUM", media: [reel(null), reel(null)] })]);
      await t.trendFetch.fetchAll();
      t.downloads.handles = () => true;
      await expect(t.candidates.videoAddress("set")).rejects.toThrow("cannot be shown");
    });

    it("is remade also from its cover; an original reads the cover only and is steered away from recent posts", async () => {
      const { t, c } = await pick("https://cdn/reel1.mp4");
      t.feed.accounts.set("tina", [
        fetched("reel1", { mediaType: "VIDEO", media: [reel("https://cdn/reel1.mp4")] }),
        fetched("reel2", { mediaType: "VIDEO", media: [reel("https://cdn/reel2.mp4")] }),
        fetched("reel3", { mediaType: "VIDEO", media: [reel(null)] }),
      ]);
      await t.trendFetch.fetchAll();
      await t.candidates.writePrompt(c.id);
      await t.candidates.writePrompt((await t.candidates.pickFromPost("reel2")).id);
      const cover: Candidate = await t.candidates.pickFromPost("reel3");
      await t.candidates.writePrompt(cover.id);
      for (const call of t.ai.calls) expect(call).not.toContain("clearly different");
      await t.candidates.writePrompt(c.id, "", { original: true });
      expect(t.ai.calls[3]).toContain("clearly different outfit, setting and action");
      expect(t.ai.kinds).toEqual(["video", "video", "cover", "cover"]);
    });
  });

  it("discarding a post returns images to Studio; discarding in Studio returns the Instagram post to Trends", async () => {
    const t: Awaited<ReturnType<typeof setup>> = await setup();
    const {
      c,
      r,
    }: {
      c: Candidate;
      r: FlowResult;
    } = await goodImage(t);
    const p: Publication = await t.posts.create([r.id]);
    expect((await t.posts.list()).map((x) => x.id)).toEqual([p.id]);

    // Discard post -> image returns to Studio / ready
    await t.posts.remove(p.id);
    expect(await t.posts.list()).toEqual([]);
    expect((await t.candidates.listResults()).map((x) => x.id)).toEqual([r.id]);

    // Discard candidate -> original Instagram post returns to Trends
    await t.candidates.discard(c.id);
    expect(await t.candidates.list()).toEqual([]);
    expect((await t.trends.list()).map((x) => x.id)).toContain(c.postId);
  });

  it("discarding a published post removes it from History and returns its images to Studio", async () => {
    const t: Awaited<ReturnType<typeof setup>> = await setup("https://media.example");
    const {
      r,
    }: {
      c: Candidate;
      r: FlowResult;
    } = await goodImage(t);
    const p: Publication = await t.posts.create([r.id]);
    await t.posts.update(p.id, { caption: "Hello", hashtags: ["a"], platforms: ["instagram"] });
    const pub: Publication = await t.publishing.submit(p.id, "now", null);
    expect(pub.status).toBe("published");

    await t.posts.remove(pub.id);
    expect(await t.posts.list()).toEqual([]);
    expect((await t.candidates.listResults()).map((x) => x.id)).toEqual([r.id]);
  });

  it("blocks discarding or deleting an image/candidate while it is in a post, and allows permanent delete once removed", async () => {
    const t: Awaited<ReturnType<typeof setup>> = await setup();
    const {
      c,
      r,
    }: {
      c: Candidate;
      r: FlowResult;
    } = await goodImage(t);
    const p: Publication = await t.posts.create([r.id]);

    await expect(t.candidates.discard(c.id)).rejects.toThrow("Discard the post in Posts first");
    await expect(t.candidates.setResult(r.id, "pending")).rejects.toThrow("Discard the post in Posts first");
    await expect(t.candidates.removeResult(r.id)).rejects.toThrow("Discard the post in Posts first");

    await t.posts.remove(p.id);
    await t.candidates.removeResult(r.id);
    expect(await t.candidates.listResults()).toEqual([]);
    expect(t.store.files.has(r.file)).toBe(false);
  });
});
