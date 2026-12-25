import { describe, expect, it, vi } from "vitest";
import { PublicationFormat, type PublishRequest } from "@/modules/publishing";
import type { YoutubeVideoMetadata } from "@/plugins/youtube/model/youtube-payload";
import type { YoutubeClient } from "@/plugins/youtube/youtube-client";
import { YOUTUBE_UPLOAD_SCOPE } from "@/plugins/youtube/youtube-oauth-provider";
import { titleOf, YoutubePublisher } from "@/plugins/youtube/youtube-publisher";

function fakeClient(configured: boolean = true): { client: YoutubeClient; uploads: [Blob, YoutubeVideoMetadata][] } {
  const uploads: [Blob, YoutubeVideoMetadata][] = [];
  const refuse = (): Promise<never> => Promise.reject(new Error("not used"));
  return {
    uploads,
    client: {
      configured,
      ready: async () => configured,
      check: refuse,
      channel: refuse,
      report: refuse,
      get: refuse,
      post: refuse,
      uploadVideo: async (video, metadata) => {
        uploads.push([video, metadata]);
        return "abc123";
      },
    },
  };
}
const request: PublishRequest = {
  media: [{ url: "https://media.test/results/clip.mp4", kind: "video", read: async () => new Uint8Array([1, 2]) }],
  format: PublicationFormat.REEL,
  caption: "Morning light <3\n\nCoffee first.\n\n#cozy #morning",
  altText: "",
  locationId: null,
  collaborators: [],
  aiLabel: true,
  paidPartnership: false,
};

describe("YouTube publisher", () => {
  it("uploads the video with a title, the description and the label for AI content", async () => {
    const { client, uploads } = fakeClient();
    expect(await new YoutubePublisher(client, null).publish(request)).toEqual({
      platform: "youtube",
      ok: true,
      id: "abc123",
      permalink: "https://www.youtube.com/watch?v=abc123",
    });
    const [video, metadata] = uploads[0]!;
    expect([video.type, video.size]).toEqual(["video/mp4", 2]);
    expect(metadata).toEqual({
      snippet: {
        title: "Morning light 3", // YouTube refuses < and >
        description: "Morning light 3\n\nCoffee first.\n\n#cozy #morning",
        categoryId: "22",
      },
      status: { privacyStatus: "public", selfDeclaredMadeForKids: false, containsSyntheticMedia: true },
    });
  });

  it("says when somebody pays, and keeps the description within YouTube's 5000 bytes", async () => {
    const { client, uploads } = fakeClient();
    await new YoutubePublisher(client, null).publish({
      ...request,
      paidPartnership: true,
      aiLabel: false,
      caption: "Đà Lạt ".repeat(1500),
    });
    const metadata: YoutubeVideoMetadata = uploads[0]![1];
    expect(metadata.paidProductPlacementDetails).toEqual({ hasPaidProductPlacement: true });
    expect(metadata.status.containsSyntheticMedia).toBe(false);
    expect(new TextEncoder().encode(metadata.snippet.description).length).toBeLessThanOrEqual(5000);
  });

  it("takes videos only", async () => {
    const { client, uploads } = fakeClient();
    const read = vi.fn(async () => new Uint8Array());
    await expect(
      new YoutubePublisher(client, null).publish({
        ...request,
        media: [{ url: "https://media.test/a.jpg", kind: "image", read }],
      }),
    ).rejects.toThrow("videos only");
    expect(uploads).toHaveLength(0);
  });

  it("is ready only when the linked channel gave the upload permission", async () => {
    const { client } = fakeClient(false);
    const linked = (scope: string | null) => new YoutubePublisher(client, { scope: async () => scope }).ready();
    expect(await linked("https://www.googleapis.com/auth/youtube.readonly")).toBe(false);
    expect(await linked(`https://www.googleapis.com/auth/youtube.readonly ${YOUTUBE_UPLOAD_SCOPE}`)).toBe(true);
    expect(await linked(null)).toBe(false);
    expect(await new YoutubePublisher(client, null).ready()).toBe(false);
  });

  it("makes a title of the first line that is not only hashtags, cut at a word", () => {
    expect(titleOf("#ad\nMy desk lamp")).toBe("My desk lamp");
    expect(titleOf("  \n")).toBe("New video");
    const long: string = titleOf("word ".repeat(40));
    expect(long.length).toBeLessThanOrEqual(100);
    expect(long).toMatch(/word…$/);
  });
});
