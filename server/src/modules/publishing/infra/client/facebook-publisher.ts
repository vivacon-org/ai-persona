import { PublicationFormat } from "../../domain/valueobject/publication-format";
import type { PlatformResult } from "../../domain/valueobject/platform-result";
import type { PublishRequest } from "../../domain/valueobject/publish-request";
import type { Publisher } from "../../domain/port/publisher";
import { MetaError } from "../../../shared/infra/client/meta-error";
import type { MetaGraph } from "../../../shared/infra/client/meta-graph";

export class FacebookPublisher implements Publisher {
  readonly platform = "facebook";

  constructor(private metaApi: MetaGraph, private pageId: string) {}

  async publish(request: PublishRequest): Promise<PlatformResult> {
    if (!this.pageId) return { platform: this.platform, ok: false, error: "META_PAGE_ID is empty" };
    const page = await this.metaApi.get(this.pageId, { fields: "access_token" });
    const pageToken = page.access_token;
    if (!pageToken) throw new MetaError("Meta did not return a Facebook Page access token.");
    const postId = await this.publishToPage(request, pageToken);
    if (!postId) throw new MetaError("Facebook did not return a published media ID.");
    const info = request.format === PublicationFormat.STORY ? null : await this.metaApi.get(postId, { fields: "permalink_url" }, pageToken).catch(() => null);
    return { platform: this.platform, ok: true, id: postId, ...(info?.permalink_url ? { permalink: info.permalink_url } : {}) };
  }

  private async publishToPage(request: PublishRequest, pageToken: string): Promise<string> {
    const photosPath = `${this.pageId}/photos`;
    const firstMedia = request.media[0];
    if (!firstMedia) throw new MetaError("No media to publish.");
    switch (request.format) {
      case PublicationFormat.REEL:
        return this.publishVideo("video_reels", firstMedia.url, pageToken, request.caption);
      case PublicationFormat.STORY:
        if (firstMedia.kind === "video") return this.publishVideo("video_stories", firstMedia.url, pageToken);
        const photo = await this.metaApi.post(photosPath, { url: firstMedia.url, published: "false" }, pageToken);
        const story = await this.metaApi.post(`${this.pageId}/photo_stories`, { photo_id: photo.id }, pageToken);
        return story.post_id ?? story.id;
      case PublicationFormat.PHOTO:
        const published = await this.metaApi.post(photosPath, { url: firstMedia.url, message: request.caption }, pageToken);
        return published.post_id ?? published.id;
      case PublicationFormat.CAROUSEL:
        if (request.media.some((media) => media.kind !== "image")) throw new MetaError("Facebook Page carousels accept photos only.");
        const attachments: { media_fbid: string }[] = [];
        for (const media of request.media) {
          const child = await this.metaApi.post(photosPath, { url: media.url, published: "false" }, pageToken);
          attachments.push({ media_fbid: child.id });
        }
        return (await this.metaApi.post(`${this.pageId}/feed`, { message: request.caption, attached_media: JSON.stringify(attachments) }, pageToken)).id;
    }
  }

  private async publishVideo(edge: "video_reels" | "video_stories", mediaUrl: string, pageToken: string, caption = ""): Promise<string> {
    const path = `${this.pageId}/${edge}`;
    const session = await this.metaApi.post(path, { upload_phase: "start" }, pageToken);
    const videoId = session.video_id;
    if (typeof videoId !== "string" || !videoId) throw new MetaError("Facebook did not open a video upload session.");
    await this.metaApi.uploadHostedVideo(videoId, mediaUrl, pageToken);
    const completion = await this.metaApi.post(path, { upload_phase: "finish", video_id: videoId,
      ...(edge === "video_reels" ? { video_state: "PUBLISHED", description: caption } : {}) }, pageToken);
    if (completion.success !== true && !completion.post_id) throw new MetaError("Facebook did not accept the video for publishing.");
    return completion.post_id ?? videoId;
  }
}
