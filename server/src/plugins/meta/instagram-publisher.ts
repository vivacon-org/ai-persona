import {
  type Issue,
  type PlatformResult,
  type PostFacts,
  PublicationFormat,
  type Publisher,
  type PublishRequest,
} from "@/modules/publishing";
import { hiddenStep } from "@/modules/shared/domain/util/hidden-step";
import { objectsOf, textOf, timeOf } from "@/modules/shared/domain/util/json-read";
import type { JsonObject } from "@/modules/shared/domain/valueobject/json-value";
import { UnansweredError } from "@/modules/shared/domain/valueobject/unanswered-error";
import { MetaError } from "./meta-error";
import { metaPostIssues } from "./meta-post-rules";
import type { MetaClient } from "./meta-client";
import type { MetaPayload } from "./model/meta-payload";

/** A lost answer: how often, and how long apart, Instagram is asked whether the post is online. */
const LOST_ANSWER_CHECKS: number = 3;
const LOST_ANSWER_WAIT_MS: number = 5_000;
/** Instagram's clock may differ from ours. */
const CLOCK_SLACK_MS: number = 5 * 60_000;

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
        const child: MetaPayload = await hiddenStep(
          this.metaClient.post(mediaPath, {
            ...mediaParameters(media),
            is_carousel_item: "true",
            ...(media.kind === "video" ? { media_type: "VIDEO" } : {}),
          }),
        );
        children.push(child.id);
      }
      await this.waitForContainers(children, checks, pollInterval, 1);
      creationId = (
        await hiddenStep(
          this.metaClient.post(mediaPath, { ...common, media_type: "CAROUSEL", children: children.join(",") }),
        )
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
        await hiddenStep(
          this.metaClient.post(mediaPath, {
            ...common,
            ...mediaParameters(firstMedia),
            ...(mediaType ? { media_type: mediaType } : {}),
          }),
        )
      ).id;
    }

    await this.waitForContainers([creationId], checks, pollInterval);
    const startedAt: number = Date.now();
    let published: MetaPayload;
    try {
      published = await this.metaClient.post(`${instagramUserId}/media_publish`, { creation_id: creationId });
    } catch (error) {
      if (!(await this.wentOnline(creationId, error))) throw error;
      return { platform: this.platform, ok: true, ...(story ? {} : await this.findPost(request.caption, startedAt)) };
    }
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

  /**
   * Publishing failed, or its answer got lost. Instagram can put a post online all the same, and only the container
   * tells: a second try with a new one would post it twice.
   */
  private async wentOnline(creationId: string, error: unknown): Promise<boolean> {
    const lost: boolean = error instanceof UnansweredError;
    for (let check: number = 0; check < (lost ? LOST_ANSWER_CHECKS : 1); check++) {
      if (check) await this.wait(LOST_ANSWER_WAIT_MS);
      const container: MetaPayload | null = await this.metaClient
        .get(creationId, { fields: "status_code" })
        .catch(() => null);
      if (container?.status_code === "PUBLISHED") return true;
      if (lost && (container?.status_code === "ERROR" || container?.status_code === "EXPIRED"))
        throw new MetaError("Instagram could not publish the media. Nothing was posted, so you can try again.");
    }
    return false;
  }

  /** The ID and link of a post whose own answer got lost; empty when it cannot be told apart from others. */
  private async findPost(caption: string, startedAt: number): Promise<Pick<PlatformResult, "id" | "permalink">> {
    if (!caption.trim()) return {};
    const { data }: JsonObject = await this.metaClient
      .get<JsonObject>(`${this.metaClient.igUserId}/media`, { fields: "id,caption,permalink,timestamp", limit: "5" })
      .catch(() => ({}));
    const post: JsonObject | undefined = objectsOf(data).find(
      (item) =>
        textOf(item.caption)?.trim() === caption.trim() && (timeOf(item.timestamp) ?? 0) >= startedAt - CLOCK_SLACK_MS,
    );
    const id: string | null = textOf(post?.id);
    const permalink: string | null = textOf(post?.permalink);
    return { ...(id ? { id } : {}), ...(permalink ? { permalink } : {}) };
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
