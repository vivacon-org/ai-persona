import { describe, expect, it } from "vitest";
import { MAX_UPLOAD_BYTES, contentTypeOf, isVideoFile } from "@/modules/shared/domain/valueobject/media-item";
import { hashtagsIn, normalizeName } from "@/modules/shared/domain/util/instagram-name-utils";
import { type Post } from "@/modules/trends";
import type { Publication } from "@/modules/publishing";
import { checkPost } from "@/modules/publishing";
import { InstagramPublisher } from "@/plugins/meta/instagram-publisher";
import { MetaClientImpl } from "@/plugins/meta/meta-client-impl";
import { median, perHour, rank } from "@/modules/trends";
import { flowPrompt } from "@/modules/studio/domain/service/prompt";
import { brief, HOUR } from "../support/helpers";
import type { RankedPost } from "@/modules/trends/index";
import type { Issue } from "@/modules/publishing/index";

const post: (id: string, sourceId: string, over?: Partial<Post>) => Post = (
  id: string,
  sourceId: string,
  over: Partial<Post> = {},
): Post => ({
  id,
  sourceId,
  username: null,
  permalink: "",
  mediaType: "IMAGE",
  productType: null,
  caption: "",
  postedAt: 0,
  media: [],
  likes: 0,
  comments: 0,
  firstSeenAt: 0,
  lastSeenAt: 0,
  status: "new",
  ...over,
});

describe("scoring", () => {
  it("uses growth between the last two snapshots", () => {
    const p: Post = post("a", "s");
    const snaps: { postId: string; at: number; likes: number; comments: number }[] = [
      { postId: "a", at: 0, likes: 100, comments: 0 },
      { postId: "a", at: 2 * HOUR, likes: 300, comments: 10 }, // +200 likes +10 comments = +230 in 2h
    ];
    expect(perHour(p, snaps, 2 * HOUR)).toBe(115);
  });

  it("skips snapshots closer than 30 minutes and falls back to age", () => {
    const p: Post = post("a", "s", { postedAt: 0, likes: 400, comments: 0 });
    expect(perHour(p, [{ postId: "a", at: 4 * HOUR, likes: 400, comments: 0 }], 4 * HOUR)).toBe(100);
    const close: { postId: string; at: number; likes: number; comments: number }[] = [
      { postId: "a", at: 4 * HOUR - 10 * 60_000, likes: 0, comments: 0 },
      { postId: "a", at: 4 * HOUR, likes: 400, comments: 0 },
    ];
    expect(perHour(p, close, 4 * HOUR)).toBe(100);
  });

  it("hidden likes count as zero and comments still score", () => {
    const p: Post = post("a", "s", { postedAt: 0, likes: null, comments: 10 });
    expect(perHour(p, [], 10 * HOUR)).toBe(3);
  });

  it("ranks against each source's usual, with deterministic ties", () => {
    const now: number = 10 * HOUR;
    const posts: Post[] = [
      post("big1", "big", { likes: 10_000 }),
      post("big2", "big", { likes: 10_000 }),
      post("big3", "big", { likes: 12_000 }),
      post("small1", "small", { likes: 10 }),
      post("small2", "small", { likes: 10 }),
      post("small3", "small", { likes: 100 }),
    ];
    const ranked: RankedPost[] = rank(posts, new Map(), now);
    expect(ranked[0]!.id).toBe("small3"); // 10x its usual beats big3 at 1.2x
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
    expect(flowPrompt(brief, "Celine").split("\n").at(-1)).toBe("IMPORTANT: never add a watermark in the image.");
  });
});

describe("flow prompt for a Reel", () => {
  const video: {
    action: string;
    cameraMove: string;
    sound: string;
    pose: string;
    outfit: string;
    setting: string;
    lighting: string;
    camera: string;
    mood: string;
    shot?: string;
    moment?: string;
  } = {
    ...brief,
    action: "walks toward the camera, stops and smiles.",
    cameraMove: "handheld, following her",
    sound: "waves and wind",
  };
  it("asks for a short vertical clip with action, camera movement and sound, and never a watermark", () => {
    const p: string = flowPrompt(video, "Celine", "video");
    expect(p).toMatch(
      /^Celine \(my saved character\) in a real, unedited vertical 9:16 iPhone video posted as an Instagram Reel/,
    );
    expect(p).toContain("Action: walks toward the camera, stops and smiles. Follow this order and timing exactly");
    expect(p).toContain("Shots: one continuous shot, no cuts.");
    expect(p).toContain("jump cuts");
    expect(p).not.toContain("Speech");
    expect(p).toContain("Camera movement: handheld, following her.");
    expect(p).toContain("Sound: waves and wind.");
    expect(p).toContain("morphing or warping");
    expect(p.split("\n").at(-1)).toBe("IMPORTANT: never add a watermark in the video.");
  });
  const part = {
    seconds: 6,
    pose: "at the fridge",
    outfit: "pajamas",
    setting: "kitchen",
    action: "00:00-00:06: opens it",
    editing: "2 shots, cut at 00:02",
    cameraMove: "still",
    sound: "fridge hum",
    dialogue: "00:03: 'Who did this?'",
  };
  it("keeps the length, cuts, speech and text of the reference", () => {
    const p: string = flowPrompt(
      {
        ...video,
        music: "fast drums",
        parts: [{ ...part, onScreenText: "00:00-00:02, top, bold white: 'POV: day 3'" }],
      },
      "Celine",
      "video",
    );
    expect(p).toContain("about 6 seconds");
    expect(p).toContain("Shots: 2 shots, cut at 00:02.");
    expect(p).toContain("Who did this?");
    expect(p).toContain("POV: day 3");
    expect(p).toContain("any other text");
    expect(p).toContain("Sound: fridge hum. Music: fast drums.");
    expect(p).not.toContain("jump cuts");
    expect(p).not.toContain("=== PART");
    expect(p).toContain("only from my saved character");
  });
  it("a video longer than one clip gets a full prompt per part, with the music left for the end", () => {
    const p: string = flowPrompt(
      { ...video, parts: [part, { ...part, seconds: 9, pose: "on the floor" }] },
      "Celine",
      "video",
    );
    const [before, first = "", second = ""]: string[] = p.split(/^=== PART \d OF 2 ===\n/m);
    expect(before).toBe("");
    for (const prompt of [first, second]) {
      expect(prompt).toMatch(/^Celine \(my saved character\)/);
      expect(prompt).toContain("Outfit: pajamas.");
      expect(prompt).toContain("No background music");
      expect(prompt).toContain("captions or text");
    }
    expect(first).toContain("about 6 seconds");
    expect(second).toContain("about 9 seconds");
    expect(second).toContain("Part 2 of 2");
    expect(second).toContain("on the floor");
  });
  it("an image prompt stays a photo prompt", () => {
    const p: string = flowPrompt(video, "Celine");
    expect(p).toContain("iPhone photo posted on Instagram, vertical 4:5");
    expect(p).not.toMatch(/9:16|Camera movement|Sound:/);
  });
  it("a video brief without the video fields still makes a usable clip prompt", () => {
    const p: string = flowPrompt({ ...brief, moment: "laughing at something off-camera" }, null, "video");
    expect(p).toContain("Action: laughing at something off-camera.");
    expect(p).toContain("Camera movement: handheld, following her gently.");
    expect(p).toContain("Sound: music and natural ambient sound that fits the moment.");
  });
});

describe("Flow results: images and videos", () => {
  it("knows a video file and its content type", () => {
    expect(isVideoFile("results/a.mp4")).toBe(true);
    expect(isVideoFile("results/a.MOV")).toBe(true);
    expect(isVideoFile("results/a.jpg")).toBe(false);
    expect(contentTypeOf("results/a.mp4")).toBe("video/mp4");
    expect(contentTypeOf("results/a.mov")).toBe("video/quicktime");
    expect(contentTypeOf("results/a.png")).toBe("image/png");
    expect(contentTypeOf("results/a.jpg")).toBe("image/jpeg");
    expect(MAX_UPLOAD_BYTES).toBe(25 * 1024 * 1024);
  });

  it("a Reel prompt asks for about 10 seconds", () => {
    expect(flowPrompt(brief, "Celine", "video")).toContain("about 10 seconds");
    expect(flowPrompt(brief, "Celine", "video")).not.toContain("8 seconds");
  });

  it("infers a Reel for one video and skips photo-only checks", () => {
    const p: Publication = {
      resultIds: ["v"],
      caption: "Hi #aigenerated",
      hashtags: [],
      platforms: ["instagram"],
    } as object as Publication;
    const issues: Issue[] = checkPost(
      p,
      [{ file: "results/v.mp4", width: 1080, height: 1920, bytes: 5_000_000 }],
      new Set(),
      [new InstagramPublisher(new MetaClientImpl("t", "ig"))],
    );
    const errors: string[] = issues.filter((i) => i.level === "error").map((i) => i.text);
    expect(errors).toEqual([]);
  });
});
