import { PublicationFormat } from "../../domain/valueobject/publication-format";
import type { PlatformResult } from "../../domain/valueobject/platform-result";
import type { PublishRequest } from "../../domain/valueobject/publish-request";
import type { Publisher } from "../../domain/port/publisher";
import { MetaError } from "../../../shared/infra/client/meta-error";
import type { MetaGraph } from "../../../shared/infra/client/meta-graph";

export class InstagramPublisher implements Publisher {
  readonly platform = "instagram";

  constructor(private metaApi: MetaGraph, private wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))) {}

  async publish(request: PublishRequest): Promise<PlatformResult> {
    const instagramUserId = this.metaApi.igUserId;
    const mediaPath = `${instagramUserId}/media`;
    const story = request.format === PublicationFormat.STORY;
    const common: Record<string, string> = story ? {} : { caption: request.caption };
    if (!story && request.locationId) common.location_id = request.locationId;
    if (!story && request.collaborators.length) common.collaborators = JSON.stringify(request.collaborators);

    const mediaParameters = (media: PublishRequest["media"][number]): Record<string, string> => media.kind === "video"
      ? { video_url: media.url }
      : { image_url: media.url, ...(!story && request.altText ? { alt_text: request.altText } : {}) };
    const checks = { remaining: 23 };
    const pollInterval = request.media.some((media) => media.kind === "video") ? 30_000 : 4_000;
    let creationId: string;
    if (request.format === PublicationFormat.CAROUSEL) {
      const children: string[] = [];
      for (const media of request.media) {
        const child = await this.metaApi.post(mediaPath, { ...mediaParameters(media), is_carousel_item: "true",
          ...(media.kind === "video" ? { media_type: "VIDEO" } : {}) });
        children.push(child.id);
      }
      await this.waitForContainers(children, checks, pollInterval, 1);
      creationId = (await this.metaApi.post(mediaPath, { ...common, media_type: "CAROUSEL", children: children.join(",") })).id;
    } else {
      const mediaType = story ? "STORIES" : request.format === PublicationFormat.REEL ? "REELS" : null;
      const firstMedia = request.media[0];
      if (!firstMedia) throw new MetaError("No media to publish.");
      creationId = (await this.metaApi.post(mediaPath, { ...common, ...mediaParameters(firstMedia),
        ...(mediaType ? { media_type: mediaType } : {}) })).id;
    }

    await this.waitForContainers([creationId], checks, pollInterval);
    const published = await this.metaApi.post(`${instagramUserId}/media_publish`, { creation_id: creationId });
    const info = story ? null : await this.metaApi.get(published.id, { fields: "permalink" }).catch(() => null);
    return { platform: this.platform, ok: true, id: published.id, ...(info?.permalink ? { permalink: info.permalink } : {}) };
  }

  private async waitForContainers(ids: string[], checks: { remaining: number }, pollInterval: number, reserve = 0): Promise<void> {
    let pending = ids;
    for (let attempt = 0; attempt < 10 && pending.length <= checks.remaining - reserve; attempt++) {
      if (attempt) await this.wait(pollInterval);
      checks.remaining -= pending.length;
      const states = await Promise.all(pending.map(async (id) => (await this.metaApi.get(id, { fields: "status_code" })).status_code));
      const failure = states.find((state) => state === "ERROR" || state === "EXPIRED");
      if (failure) throw new MetaError(`Instagram could not process the media (${failure}). Check its format and public URL.`);
      pending = pending.filter((_, index) => states[index] !== "FINISHED");
      if (!pending.length) return;
    }
    throw new MetaError("Instagram did not finish processing the media within the publishing window.");
  }
}
