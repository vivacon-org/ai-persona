import type { InboxChannel, InboxFetch, InboxItem, InboxMessage } from "@/modules/inbox";
import { asJsonObject } from "@/modules/shared/domain/util/json-object";
import { DomainError } from "@/modules/shared/domain/valueobject/domain-error";
import type { JsonObject, JsonValue } from "@/modules/shared/domain/valueobject/json-value";
import { YOUTUBE_WATCH_URL } from "@/modules/shared/infra/client/social-urls";
import type { YoutubeClient } from "@/modules/shared/infra/client/model/youtube-client";

function stringOf(value: JsonValue | undefined): string | null {
  return typeof value === "string" && value ? value : null;
}

function authorId(snippet: JsonObject): string | null {
  return stringOf(asJsonObject(snippet.authorChannelId).value);
}

/** Comments on the tenant's YouTube videos. YouTube has no comment webhook: they arrive by sync only. */
export class YoutubeInboxChannel implements InboxChannel {
  readonly platform: "youtube" = "youtube" as const;
  readonly canHide: boolean = false;
  private channelId: string | null = null;

  constructor(private youtubeClient: YoutubeClient) {}

  /** A channel linked with Connect is read-only; the customer's own credentials may write. */
  get canReply(): boolean {
    return this.youtubeClient.configured;
  }

  ready(): Promise<boolean> {
    return this.youtubeClient.ready();
  }

  owns(): boolean {
    return false;
  }

  async recent(): Promise<InboxFetch> {
    const own: string[] = [];
    const channelId: string = await this.ownChannel();
    const { items } = await this.youtubeClient.get("commentThreads", {
      part: "snippet,replies",
      allThreadsRelatedToChannelId: channelId,
      order: "time",
      maxResults: "50",
      textFormat: "plainText",
    });
    const messages: InboxMessage[] = (items ?? []).flatMap((thread) => {
      const top: JsonObject = asJsonObject(asJsonObject(thread.snippet).topLevelComment);
      const topId: string | null = stringOf(top.id);
      const listed: JsonValue | undefined = asJsonObject(thread.replies).comments;
      const replies: JsonObject[] = Array.isArray(listed) ? listed.map(asJsonObject) : [];
      const answered: boolean = replies.some((reply) => authorId(asJsonObject(reply.snippet)) === channelId);
      const videoId: string | null = stringOf(asJsonObject(thread.snippet).videoId);
      return [top, ...replies].flatMap((comment) => {
        const id: string | null = stringOf(comment.id);
        const snippet: JsonObject = asJsonObject(comment.snippet);
        if (!id) return [];
        if (authorId(snippet) === channelId) {
          own.push(id);
          return [];
        }
        const message: InboxMessage = {
          platform: "youtube",
          kind: "comment",
          externalId: id,
          parentId: id === topId ? null : topId,
          postId: videoId,
          permalink: videoId ? `${YOUTUBE_WATCH_URL}${videoId}&lc=${id}` : null,
          author: stringOf(snippet.authorDisplayName),
          text: stringOf(snippet.textOriginal) ?? stringOf(snippet.textDisplay) ?? "",
          at: Date.parse(String(snippet.publishedAt)) || 0,
          answered: id === topId && answered,
        };
        return [message];
      });
    });
    return { messages, own };
  }

  async reply(item: InboxItem, text: string): Promise<string | null> {
    const { id } = await this.youtubeClient.post(
      "comments",
      { snippet: { parentId: item.parentId ?? item.externalId, textOriginal: text } },
      { part: "snippet" },
    );
    return id ?? null;
  }

  async hide(): Promise<void> {
    throw new DomainError("This comment cannot be hidden from here.", "invalid");
  }

  async fill(): Promise<null> {
    return null;
  }

  private async ownChannel(): Promise<string> {
    if (this.channelId) return this.channelId;
    const { items } = await this.youtubeClient.get("channels", { part: "id", mine: "true" });
    const id: string | null = stringOf(items?.[0]?.id);
    if (!id) throw new DomainError("No YouTube channel was found for this connection.", "unavailable");
    this.channelId = id;
    return id;
  }
}
