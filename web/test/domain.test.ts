import { describe, expect, it } from "vitest";
import { normalizeName, type Post } from "../src/domain/model";
import { median, perHour, rank } from "../src/domain/scoring";
import { flowPrompt, hashtagsIn } from "../src/domain/prompt";
import { brief, HOUR } from "./helpers";

const post = (id: string, sourceId: string, over: Partial<Post> = {}): Post => ({
  id, sourceId, username: null, permalink: "", mediaType: "IMAGE", productType: null, caption: "", postedAt: 0, media: [],
  likes: 0, comments: 0, firstSeenAt: 0, lastSeenAt: 0, status: "new", ...over,
});

describe("scoring", () => {
  it("uses growth between the last two snapshots", () => {
    const p = post("a", "s");
    const snaps = [
      { postId: "a", at: 0, likes: 100, comments: 0 },
      { postId: "a", at: 2 * HOUR, likes: 300, comments: 10 }, // +200 likes +10 comments = +230 in 2h
    ];
    expect(perHour(p, snaps, 2 * HOUR)).toBe(115);
  });

  it("skips snapshots closer than 30 minutes and falls back to age", () => {
    const p = post("a", "s", { postedAt: 0, likes: 400, comments: 0 });
    expect(perHour(p, [{ postId: "a", at: 4 * HOUR, likes: 400, comments: 0 }], 4 * HOUR)).toBe(100);
    const close = [
      { postId: "a", at: 4 * HOUR - 10 * 60_000, likes: 0, comments: 0 },
      { postId: "a", at: 4 * HOUR, likes: 400, comments: 0 },
    ];
    expect(perHour(p, close, 4 * HOUR)).toBe(100);
  });

  it("hidden likes count as zero and comments still score", () => {
    const p = post("a", "s", { postedAt: 0, likes: null, comments: 10 });
    expect(perHour(p, [], 10 * HOUR)).toBe(3);
  });

  it("ranks against each source's usual, with deterministic ties", () => {
    const now = 10 * HOUR;
    const posts = [
      post("big1", "big", { likes: 10_000 }), post("big2", "big", { likes: 10_000 }), post("big3", "big", { likes: 12_000 }),
      post("small1", "small", { likes: 10 }), post("small2", "small", { likes: 10 }), post("small3", "small", { likes: 100 }),
    ];
    const ranked = rank(posts, new Map(), now);
    expect(ranked[0].id).toBe("small3"); // 10x its usual beats big3 at 1.2x
    // equal boost: higher perHour first, then id
    expect(ranked.map((r) => r.id)).toEqual(["small3", "big3", "big1", "big2", "small1", "small2"]);
  });

  it("median handles even and empty lists", () => {
    expect(median([])).toBe(0);
    expect(median([4, 1, 3, 2])).toBe(2.5);
  });
});

describe("names and prompts", () => {
  it("normalizes links, @ and #", () => {
    expect(normalizeName("account", "https://www.instagram.com/cas.naf/")).toBe("cas.naf");
    expect(normalizeName("account", "@TinaXKitsune")).toBe("tinaxkitsune");
    expect(normalizeName("hashtag", "#Gym Girl")).toBe("gymgirl");
    expect(normalizeName("hashtag", "https://www.instagram.com/explore/tags/ootd/")).toBe("ootd");
  });

  it("finds hashtags in captions, unicode included", () => {
    expect(hashtagsIn("Hi #OOTD #làmđẹp and #fyp!")).toEqual(["ootd", "làmđẹp", "fyp"]);
  });

  it("flow prompt names the saved character", () => {
    expect(flowPrompt(brief, "Celine")).toMatch(/^Celine \(my saved character\)/);
    expect(flowPrompt(brief, null)).toMatch(/^My saved character/);
  });

  it("flow prompt ends with the no-watermark rule", () => {
    expect(flowPrompt(brief, "Celine").split("\n").at(-1)).toBe("IMPORTANT: never add a watermark, signature, logo or any text anywhere in the image.");
  });
});
