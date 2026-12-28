import { describe, expect, it } from "vitest";
import { MAX_UPLOAD_BYTES, contentTypeOf, isVideoFile } from "@/modules/shared/domain/valueobject/media-item";
import { hashtagsIn, normalizeName } from "@/modules/shared/domain/util/instagram-name-utils";
import { type Post } from "@/modules/trends";
import type { Publication } from "@/modules/publishing";
import { checkPost } from "@/modules/publishing";
import { InstagramPublisher } from "@/plugins/meta/instagram-publisher";
import { MetaClientImpl } from "@/plugins/meta/meta-client-impl";
import { median, perHour, rank } from "@/modules/trends";
import { type Brief, firstFramePrompt, motionPrompt } from "@/modules/studio";
import { remakeSize, shapeWords } from "@/modules/studio/domain/service/picture-shape";
import { flowPrompt } from "@/modules/studio/domain/service/prompt";
import type { BriefPart } from "@/modules/studio/domain/valueobject/brief-part";
import type { VideoShot } from "@/modules/studio/domain/valueobject/video-shot";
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

  const PHONE_WORDS: RegExp =
    /iPhone|snapshot|Who took it|Phone-camera|freckles|small wrinkles|lived-in|Caught in the middle/;

  it("a drawn reference stays a drawing, with an original design and none of the phone wording", () => {
    const p: string = flowPrompt(
      {
        ...brief,
        shot: "drawn",
        moment: "laughing and waving",
        medium: "art",
        style: "inked comic art, flat warm colors.",
      },
      "Celine",
    );
    expect(p).toMatch(
      /^Celine \(my saved character\) as the only main character of an artwork, vertical 4:5\. Not a photo\./,
    );
    expect(p).toContain("Art style: inked comic art, flat warm colors. Everything is made in this one style");
    expect(p).toContain("Moment: laughing and waving.");
    expect(p).toContain("an adult woman");
    expect(p).toContain("not a known character, costume or emblem");
    expect(p).not.toMatch(PHONE_WORDS);
    expect(p.split("\n").at(-1)).toBe("IMPORTANT: never add a watermark in the image.");
  });

  it("a studio, film or edited photo keeps its own look", () => {
    const p: string = flowPrompt(
      { ...brief, medium: "photo", style: "black and white film, hard side light" },
      "Celine",
    );
    expect(p).toMatch(/^Celine \(my saved character\) in a real photo, vertical 4:5\./);
    expect(p).toContain(
      "Photo style: black and white film, hard side light. Keep this light, color, contrast and finish.",
    );
    expect(p).not.toMatch(PHONE_WORDS);
    expect(p).not.toContain("studio lighting"); // it may be exactly what the reference has
  });

  it("a remade photo shows only what the reference shows, in its own shape", () => {
    const remake: Brief = {
      ...brief,
      remake: true,
      outfit: "red ribbed tank top, blue straight jeans",
      look: "cool colors, hard contrast",
      size: { width: 1080, height: 1080 },
    };
    const p: string = flowPrompt(remake, "Celine");
    expect(p).toMatch(/^Celine \(my saved character\) in a real, unedited phone photo, square 1:1\./);
    expect(p).toContain("exact remake of an existing picture. The only change is the person");
    expect(p).toContain(
      "Outfit: red ribbed tank top, blue straight jeans. Exactly these clothes, colors and accessories",
    );
    expect(p).toContain("Picture: cool colors, hard contrast.");
    expect(p).not.toMatch(/freckles|lived-in|Phone-camera|not perfectly centered|Caught in the middle|studio lighting/);
    const drawn: string = flowPrompt({ ...remake, medium: "art", style: "flat colors" }, "Celine");
    expect(drawn).toContain("an artwork, not a photo");
    expect(drawn).toContain("exact remake");
    expect(drawn).toContain("not a known character, costume or emblem");
  });

  it("a remade photo keeps the people next to her, with faces of their own", () => {
    const alone: Brief = { ...brief, remake: true };
    const two: Brief = { ...alone, others: "One woman on her right, black zip-up jacket, holding a fish of her own." };
    const p: string = flowPrompt(two, "Celine");
    expect(p).toMatch(
      /^Celine \(my saved character\) together with the other people described below in a real, unedited phone photo/,
    );
    expect(p).toContain(
      "The only change is one person, who is now my saved character: everything else, the other people,",
    );
    expect(p).toContain("Her outfit: o.");
    expect(p).toContain(
      "Other people with her: One woman on her right, black zip-up jacket, holding a fish of her own.",
    );
    expect(p).toContain("Show every one of them");
    expect(p).toContain("never her face twice");
    expect(flowPrompt(alone, "Celine")).not.toMatch(/other people|Her outfit/i);
  });

  it("the shape of a remake is the one of its reference, as far as Instagram takes it", () => {
    const png = (width: number, height: number): Uint8Array => {
      const bytes: Uint8Array = new Uint8Array(32);
      bytes.set([0x89, 0x50, 0x4e, 0x47]);
      new DataView(bytes.buffer).setUint32(16, width);
      new DataView(bytes.buffer).setUint32(20, height);
      return bytes;
    };
    expect(remakeSize(png(1440, 1800))).toEqual({ width: 1080, height: 1350 });
    expect(remakeSize(png(1000, 2000))).toEqual({ width: 1080, height: 1350 }); // too tall for the feed
    expect(remakeSize(png(1500, 1000))).toEqual({ width: 1080, height: 720 });
    expect(remakeSize(new Uint8Array([1]))).toBeNull();
    expect(shapeWords()).toBe("vertical 4:5");
    expect(shapeWords({ width: 1080, height: 720 })).toBe("horizontal 1.50:1");
  });

  it("an animated Reel stays animated in the script, the first frame and the clip", () => {
    const animated: Brief = { ...brief, medium: "art", style: "soft 3D animation", writtenFrom: "video" };
    for (const p of [flowPrompt(animated, "Celine", "video"), firstFramePrompt(animated), motionPrompt(animated)]) {
      expect(p).toContain("an animated vertical 9:16 video, not a real-life recording");
      expect(p).toContain("Art style: soft 3D animation.");
      expect(p).toContain("not a known character, costume or emblem");
      expect(p).toContain("exact remake");
      expect(p).not.toMatch(/iPhone|freckles|Realism|Real fabric/);
    }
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
    expect(p).toContain("Action: walks toward the camera, stops and smiles.");
    expect(p).toContain("one continuous take, no cuts");
    expect(p).toContain("jump cuts");
    expect(p).not.toContain("Speech");
    expect(p).toContain("Camera movement: handheld, following her.");
    expect(p).toContain("Sound: waves and wind.");
    expect(p).toContain("morphing or warping");
    expect(p.split("\n").at(-1)).toBe("IMPORTANT: never add a watermark in the video.");
  });
  const shot: VideoShot = {
    start: 0,
    end: 2,
    cut: true,
    pose: "at the fridge",
    action: "opens it",
    outfit: "pajamas",
    cameraAngle: "hip height, looking slightly up",
    cameraDistance: "2 m",
    frameTop: "10% space",
    frameBottom: "knees",
    composition: "left third",
    background: "kitchen, window on the right",
    cameraMove: "locked off",
    sound: "fridge hum",
  };
  const closer: VideoShot = { ...shot, start: 2, end: 6, cameraDistance: "0.7 m", dialogue: "'Who did this?'" };
  const part: BriefPart = { seconds: 6, shots: [shot, closer] };
  it("keeps the camera, place, cuts, speech and text of the reference", () => {
    const p: string = flowPrompt(
      {
        ...video,
        music: "fast drums",
        parts: [{ ...part, shots: [shot, closer] }],
      },
      "Celine",
      "video",
    );
    expect(p).toContain("about 6 seconds");
    expect(p).toContain("[00:00-00:02] First shot\nCamera height and angle: hip height, looking slightly up.");
    expect(p).toContain("Camera distance: 2 m.");
    expect(p).toContain("lowest visible part of her: knees.");
    expect(p).toContain("[00:02-00:06] CUT to a new shot\nCamera distance: 0.7 m.");
    expect(p.match(/Background: kitchen, window on the right\./g)).toHaveLength(1); // unchanged: said once
    expect(p).toContain("Who did this?");
    expect(p).toContain("captions, subtitles, text overlays");
    expect(p).toContain("Music: fast drums.");
    expect(p).not.toContain("jump cuts");
    expect(p).not.toContain("=== PART");
    expect(p).toContain("only from my saved character");
  });
  it("adds no camera or background of its own, which would override the reference", () => {
    const p: string = flowPrompt({ ...video, parts: [part] }, "Celine", "video");
    expect(p).not.toMatch(/out of focus|lived-in|no drone|handheld/);
    const remake: string = flowPrompt(
      { ...video, look: "cool, high contrast", writtenFrom: "video", parts: [part] },
      "Celine",
      "video",
    );
    expect(remake).toContain("exact remake of an existing video. The only change is the person");
    expect(remake).not.toMatch(/freckles|true-to-life colors|color grading/);
  });
  it("a video longer than one clip gets a full prompt per part, with the music left for the end", () => {
    const p: string = flowPrompt(
      { ...video, parts: [part, { seconds: 9, shots: [{ ...shot, end: 9, pose: "on the floor" }] }] },
      "Celine",
      "video",
    );
    const [before, first = "", second = ""]: string[] = p.split(/^=== PART \d OF 2 ===\n/m);
    expect(before).toBe("");
    for (const prompt of [first, second]) {
      expect(prompt).toMatch(/^Celine \(my saved character\)/);
      expect(prompt).toContain("Outfit: pajamas.");
      expect(prompt).toContain("Background: kitchen, window on the right.");
      expect(prompt).toContain("No background music");
      expect(prompt).toContain("captions, subtitles, text overlays");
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
