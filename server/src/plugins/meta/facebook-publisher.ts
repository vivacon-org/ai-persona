import {
  type Issue,
  type PlatformResult,
  type PostFacts,
  PublicationFormat,
  type Publisher,
  type PublishRequest,
} from "@/modules/publishing";
import { hiddenStep } from "@/modules/shared/domain/util/hidden-step";
import { isVideoFile } from "@/modules/shared/domain/valueobject/media-item";
import { MetaError } from "./meta-error";
import { metaPostIssues } from "./meta-post-rules";
import type { MetaClient } from "./meta-client";
import type { MetaPayload } from "./model/meta-payload";

export class FacebookPublisher implements Publisher {
  readonly platform: string = "facebook";
  readonly name: string = "Facebook";
  readonly carouselVideos: boolean = false;

  constructor(
    private metaClient: MetaClient,
    private pageId: string,
  ) {}

  async ready(): Promise<boolean> {
    return this.metaClient.configured && this.pageId !== "";
  }

  check(post: PostFacts): Issue[] {
    // Meta's publishing API takes the AI label for Reels and video Stories only, and no paid partnership label.
    const labelledByApi: boolean =
      post.format === PublicationFormat.REEL ||
      (post.format === PublicationFormat.STORY && post.media.some(({ file }) => isVideoFile(file)));
    return [
      ...(post.aiLabel && !labelledByApi
        ? [
            {
              level: "warn" as const,
              text: "Facebook takes the AI label from this app only for Reels and video Stories. Add it to this post on Facebook after posting.",
            },
          ]
        : []),
      ...(post.paidPartnership
        ? [
            {
              level: "warn" as const,
              text: "Facebook does not take the paid partnership label from this app. Add it to this post on Facebook after posting.",
            },
          ]
        : []),
      ...metaPostIssues(post),
    ];
  }

  async publish(request: PublishRequest): Promise<PlatformResult> {
    if (!this.pageId) return { platform: this.platform, ok: false, error: "META_PAGE_ID is empty" };
    const page: MetaPayload = await this.metaClient.get(this.pageId, { fields: "access_token" });
    const pageToken: string | undefined = page.access_token;
    if (!pageToken) throw new MetaError("Meta did not return a Facebook Page access token.");
    const postId: string = await this.publishToPage(request, pageToken);
    if (!postId) throw new MetaError("Facebook did not return a published media ID.");
    const info: MetaPayload | null =
      request.format === PublicationFormat.STORY
        ? null
        : await this.metaClient.get(postId, { fields: "permalink_url" }, pageToken).catch(() => null);
    return {
      platform: this.platform,
      ok: true,
      id: postId,
      ...(info?.permalink_url ? { permalink: info.permalink_url } : {}),
    };
  }

  private async publishToPage(request: PublishRequest, pageToken: string): Promise<string> {
    const photosPath: string = `${this.pageId}/photos`;
    const firstMedia: { url: string; kind: "image" | "video" } | undefined = request.media[0];
    if (!firstMedia) throw new MetaError("No media to publish.");
    switch (request.format) {
      case PublicationFormat.REEL:
        return this.publishVideo("video_reels", firstMedia.url, pageToken, request);
      case PublicationFormat.STORY:
        if (firstMedia.kind === "video") return this.publishVideo("video_stories", firstMedia.url, pageToken, request);
        const photo: MetaPayload = await hiddenStep(
          this.metaClient.post(photosPath, { url: firstMedia.url, published: "false" }, pageToken),
        );
        const story: MetaPayload = await this.metaClient.post(
          `${this.pageId}/photo_stories`,
          { photo_id: photo.id },
          pageToken,
        );
        return story.post_id ?? story.id;
      case PublicationFormat.PHOTO:
        const published: MetaPayload = await this.metaClient.post(
          photosPath,
          { url: firstMedia.url, message: request.caption },
          pageToken,
        );
        return published.post_id ?? published.id;
      case PublicationFormat.CAROUSEL:
        if (request.media.some((media) => media.kind !== "image"))
          throw new MetaError("Facebook Page carousels accept photos only.");
        const attachments: { media_fbid: string }[] = [];
        for (const media of request.media) {
          const child: MetaPayload = await hiddenStep(
            this.metaClient.post(photosPath, { url: media.url, published: "false" }, pageToken),
          );
          attachments.push({ media_fbid: child.id });
        }
        return (
          await this.metaClient.post(
            `${this.pageId}/feed`,
            { message: request.caption, attached_media: JSON.stringify(attachments) },
            pageToken,
          )
        ).id;
    }
  }

  private async publishVideo(
    edge: "video_reels" | "video_stories",
    mediaUrl: string,
    pageToken: string,
    { caption, aiLabel }: PublishRequest,
  ): Promise<string> {
    const path: string = `${this.pageId}/${edge}`;
    const session: MetaPayload = await hiddenStep(this.metaClient.post(path, { upload_phase: "start" }, pageToken));
    const videoId: string | undefined = session.video_id;
    if (typeof videoId !== "string" || !videoId) throw new MetaError("Facebook did not open a video upload session.");
    await hiddenStep(this.metaClient.uploadHostedVideo(videoId, mediaUrl, pageToken));
    const completion: MetaPayload = await this.metaClient.post(
      path,
      {
        upload_phase: "finish",
        video_id: videoId,
        ...(aiLabel ? { is_ai_generated: "true" } : {}),
        ...(edge === "video_reels" ? { video_state: "PUBLISHED", description: caption } : {}),
      },
      pageToken,
    );
    if (completion.success !== true && !completion.post_id)
      throw new MetaError("Facebook did not accept the video for publishing.");
    return completion.post_id ?? videoId;
  }
}
