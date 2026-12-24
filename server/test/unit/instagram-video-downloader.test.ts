import { describe, expect, it } from "vitest";
import { InstagramVideoDownloader } from "@/plugins/meta/instagram-video-downloader";

const REEL = "https://www.instagram.com/reel/Abc-1_2/";
const CLIP = "https://scontent-x.cdninstagram.com/v/clip.mp4?sig=1";
const post = (code: string, url: string) => ({ code, video_versions: [{ url, width: 720 }] });
const pageOf = (...posts: unknown[]): string =>
  `<html><script type="application/json" data-sjs>{"other":1}</script><script type="application/json" data-sjs>${JSON.stringify({ require: [["x", { items: posts }]] })}</script></html>`;

const MP4 = "\0\0\0\x20ftypisom";

/** Instagram: one page, and file servers that send `file`. */
function setup(page: string, status = 200, file = { body: MP4, status: 200 }) {
  const calls: string[] = [];
  const http = (async (url: string, init?: RequestInit) => {
    calls.push(url);
    const headers: Headers = new Headers(init?.headers);
    // Like Instagram: no video for a client that does not ask for a page or does not say what it is.
    if (
      url.startsWith("https://www.instagram.com/") &&
      !(headers.get("accept") === "text/html" && headers.get("user-agent"))
    )
      return new Response("unsupported browser");
    return url.startsWith("https://www.instagram.com/")
      ? new Response(page, { status })
      : new Response(file.body, { status: file.status });
  }) as object as typeof fetch;
  return { downloader: new InstagramVideoDownloader(http), calls };
}

describe("the video of a public Reel", () => {
  it("is taken from links of single posts only", () => {
    const { downloader } = setup("");
    for (const link of [REEL, "https://instagram.com/tina/reel/Abc/?igsh=1", "https://www.instagram.com/p/Abc/"])
      expect(downloader.handles(link), link).toBe(true);
    for (const link of [
      "https://www.instagram.com/tina/",
      "https://www.instagram.com.evil.test/reel/Abc/",
      "http://localhost:8787/reel/Abc",
      "https://www.youtube.com/shorts/abcdefghijk",
    ])
      expect(downloader.handles(link), link).toBe(false);
  });

  it("is read from the page's own data, not from another post on it", async () => {
    const { downloader, calls } = setup(
      pageOf(post("Other", "https://a.cdninstagram.com/other.mp4"), post("Abc-1_2", CLIP)),
    );
    expect(new TextDecoder().decode(await downloader.download(REEL + "?igsh=secret", 100))).toBe(MP4);
    expect(calls).toEqual(["https://www.instagram.com/p/Abc-1_2/", CLIP]);
    expect(await downloader.locate(REEL)).toBe(CLIP);
    expect(calls).toHaveLength(3); // the page only: a player loads the file itself
  });

  it("is refused when it is hidden, too large, on another server, or Instagram says stop", async () => {
    await expect(setup("<html></html>").downloader.download(REEL, 100)).rejects.toThrow("shows no video");
    await expect(setup(pageOf(post("Abc-1_2", CLIP))).downloader.download(REEL, 2)).rejects.toThrow("too large");
    const elsewhere = setup(pageOf(post("Abc-1_2", "https://169.254.169.254/clip.mp4")));
    await expect(elsewhere.downloader.download(REEL, 100)).rejects.toThrow("shows no video");
    expect(elsewhere.calls).toHaveLength(1);
    await expect(setup("", 429).downloader.download(REEL, 100)).rejects.toThrow("Try later");
  });

  it("is not found on the page of a photo, a carousel or a page with broken data", async () => {
    const carousel = { code: "Abc-1_2", video_versions: null, carousel_media: [{ video_versions: [{ url: CLIP }] }] };
    const broken = '<script type="application/json">{"code":"Abc-1_2","video_versions":</script>';
    for (const page of [pageOf(carousel), pageOf({ code: "Abc-1_2", video_versions: [] }), broken])
      await expect(setup(page).downloader.download(REEL, 100)).rejects.toThrow("shows no video");
    const { downloader } = setup(broken + pageOf(post("Abc-1_2", CLIP)));
    expect((await downloader.download(REEL, 100)).length).toBe(MP4.length);
  });

  it("must be a real video from the server that was checked", async () => {
    const page: string = pageOf(post("Abc-1_2", CLIP));
    const download = (body: string, status = 200) => setup(page, 200, { body, status }).downloader.download(REEL, 100);
    await expect(download("BBBBBBBBBBBB")).rejects.toThrow("did not send a video");
    await expect(download("", 302)).rejects.toThrow("HTTP 302");
    await expect(download("gone", 403)).rejects.toThrow("HTTP 403");
    await expect(setup("", 404).downloader.download(REEL, 100)).rejects.toThrow("HTTP 404");
  });

  it("says when Instagram cannot be reached", async () => {
    const offline = (async () => Promise.reject(new TypeError("fetch failed"))) as typeof fetch;
    await expect(new InstagramVideoDownloader(offline).download(REEL, 100)).rejects.toThrow("could not be reached");
  });
});
