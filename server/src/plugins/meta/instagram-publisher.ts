import {
  type Issue,
  type PlatformResult,
  type PostFacts,
  PublicationFormat,
  type Publisher,
  type PublishRequest,
} from "@/modules/publishing";
import { MetaError } from "./meta-error";
import { metaPostIssues } from "./meta-post-rules";
import type { MetaClient } from "./meta-client";
import type { MetaPayload } from "./model/meta-payload";

export class InstagramPublisher implements Publisher {
  readonly platform: string = "instagram";
  readonly name: string = "Instagram";

  constructor(
    private metaClient: MetaClient,
    private wait: (ms: number) => Promise<void> = (ms) => new Promise<void>((resolve) => setTimeout(resolve, ms)),
  ) {}

  async ready(): Promise<boolean> {
    return this.metaClient.configured;
  }

  check(post: PostFacts): Issue[] {
    return metaPostIssues(post);
  }

  async publish(request: PublishRequest): Promise<PlatformResult> {
    const instagramUserId: string = this.metaClient.igUserId;
    const mediaPath: string = `${instagramUserId}/media`;
    const story: boolean = request.format === PublicationFormat.STORY;
    // Labels go on the post itself, never on the items of a carousel. Stories take them too.
    const common: Record<string, string> = {
      ...(story ? {} : { caption: request.caption }),
      ...(request.aiLabel ? { is_ai_generated: "true" } : {}),
      ...(request.paidPartnership ? { is_paid_partnership: "true" } : {}),
    };
    if (!story && request.locationId) common.location_id = request.locationId;
    if (!story && request.collaborators.length) common.collaborators = JSON.stringify(request.collaborators);

    const mediaParameters: (media: PublishRequest["media"][number]) => Record<string, string> = (
      media: PublishRequest["media"][number],
    ): Record<string, string> =>
      media.kind === "video"
        ? { video_url: media.url }
        : { image_url: media.url, ...(!story && request.altText ? { alt_text: request.altText } : {}) };
    const checks: { remaining: number } = { remaining: 23 };
    const pollInterval: 30000 | 4000 = request.media.some((media) => media.kind === "video") ? 30_000 : 4_000;
    let creationId: string;
    if (request.format === PublicationFormat.CAROUSEL) {
      const children: string[] = [];
      for (const media of request.media) {
        const child: MetaPayload = await this.metaClient.post(mediaPath, {
          ...mediaParameters(media),
          is_carousel_item: "true",
          ...(media.kind === "video" ? { media_type: "VIDEO" } : {}),
        });
        children.push(child.id);
      }
      await this.waitForContainers(children, checks, pollInterval, 1);
      creationId = (
        await this.metaClient.post(mediaPath, { ...common, media_type: "CAROUSEL", children: children.join(",") })
      ).id;
    } else {
      const mediaType: "STORIES" | "REELS" | null = story
        ? "STORIES"
        : request.format === PublicationFormat.REEL
          ? "REELS"
          : null;
      const firstMedia: PublishRequest["media"][number] | undefined = request.media[0];
      if (!firstMedia) throw new MetaError("No media to publish.");
      creationId = (
        await this.metaClient.post(mediaPath, {
          ...common,
          ...mediaParameters(firstMedia),
          ...(mediaType ? { media_type: mediaType } : {}),
        })
      ).id;
    }

    await this.waitForContainers([creationId], checks, pollInterval);
    const published: MetaPayload = await this.metaClient.post(`${instagramUserId}/media_publish`, {
      creation_id: creationId,
    });
    const info: MetaPayload | null = story
      ? null
      : await this.metaClient.get(published.id, { fields: "permalink" }).catch(() => null);
    return {
      platform: this.platform,
      ok: true,
      id: published.id,
      ...(info?.permalink ? { permalink: info.permalink } : {}),
    };
  }

  private async waitForContainers(
    ids: string[],
    checks: { remaining: number },
    pollInterval: number,
    reserve = 0,
  ): Promise<void> {
    let pending: string[] = ids;
    for (let attempt: number = 0; attempt < 10 && pending.length <= checks.remaining - reserve; attempt++) {
      if (attempt) await this.wait(pollInterval);
      checks.remaining -= pending.length;
      const states: (string | undefined)[] = await Promise.all(
        pending.map(async (id) => (await this.metaClient.get(id, { fields: "status_code" })).status_code),
      );
      const failure: "ERROR" | "EXPIRED" | undefined = states.find((state) => state === "ERROR" || state === "EXPIRED");
      if (failure)
        throw new MetaError(`Instagram could not process the media (${failure}). Check its format and public URL.`);
      pending = pending.filter((_, index) => states[index] !== "FINISHED");
      if (!pending.length) return;
    }
    throw new MetaError("Instagram did not finish processing the media within the publishing window.");
  }
}
