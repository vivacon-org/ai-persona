import type { InboxChannel, InboxFetch, InboxItem, InboxMessage } from "@/modules/inbox";
import { asJsonObject } from "@/modules/shared/domain/util/json-object";
import type { JsonObject } from "@/modules/shared/domain/valueobject/json-value";
import type { MetaClient } from "./meta-client";
import { INBOX_PAGE, rowsOf, sendReply, stringOf } from "./meta-comment-payload";

/** Comments and mentions of the persona's Instagram professional account. */
export class InstagramInboxChannel implements InboxChannel {
  readonly platform: "instagram" = "instagram" as const;
  readonly name: string = "Instagram";
  readonly canReply: boolean = true;
  readonly canHide: boolean = true;

  constructor(private metaClient: MetaClient) {}

  async ready(): Promise<boolean> {
    return this.metaClient.configured;
  }

  owns(accountId: string): boolean {
    return this.metaClient.configured && accountId === this.metaClient.igUserId;
  }

  async recent(): Promise<InboxFetch> {
    const own: string[] = [];
    const fields: string = "id,text,timestamp,username";
    const media: JsonObject = await this.metaClient.get<JsonObject>(`${this.metaClient.igUserId}/media`, {
      fields: `id,permalink,username,comments.limit(${INBOX_PAGE.comments}){${fields},replies.limit(${INBOX_PAGE.replies}){${fields}}}`,
      limit: INBOX_PAGE.posts,
    });
    const messages: InboxMessage[] = rowsOf(media).flatMap((post) => {
      const username: string | null = stringOf(post.username);
      const message = (comment: JsonObject, parentId: string | null): InboxMessage[] => {
        const id: string | null = stringOf(comment.id);
        if (!id) return [];
        if (username && comment.username === username) {
          own.push(id);
          return [];
        }
        return [
          {
            platform: "instagram",
            kind: "comment",
            externalId: id,
            parentId,
            postId: stringOf(post.id),
            permalink: stringOf(post.permalink),
            author: stringOf(comment.username),
            text: stringOf(comment.text) ?? "",
            at: Date.parse(String(comment.timestamp)) || 0,
            answered:
              parentId === null && rowsOf(comment.replies).some((reply) => username && reply.username === username),
          },
        ];
      };
      return rowsOf(post.comments).flatMap((comment) => [
        ...message(comment, null),
        ...rowsOf(comment.replies).flatMap((reply) => message(reply, stringOf(comment.id))),
      ]);
    });
    return { messages, own };
  }

  reply(item: InboxItem, text: string): Promise<string | null> {
    // A mention is on somebody else's post: Meta takes the answer through the account's own mentions edge.
    if (item.kind === "mention")
      return sendReply("Instagram", () =>
        this.metaClient.post<JsonObject>(`${this.metaClient.igUserId}/mentions`, {
          media_id: item.postId ?? item.externalId,
          ...(item.postId && item.postId !== item.externalId ? { comment_id: item.externalId } : {}),
          message: text,
        }),
      );
    // Instagram threads are one level deep: an answer to a reply goes under the top comment and names its author.
    const message: string = item.parentId && item.author ? `@${item.author} ${text}` : text;
    return sendReply("Instagram", () =>
      this.metaClient.post<JsonObject>(`${item.parentId ?? item.externalId}/replies`, { message }),
    );
  }

  async hide(item: InboxItem): Promise<void> {
    await this.metaClient.post(item.externalId, { hide: "true" });
  }

  async fill(item: InboxItem): Promise<{ text: string; author: string | null; permalink: string | null } | null> {
    const inCaption: boolean = !item.postId || item.postId === item.externalId;
    const field: string = inCaption
      ? `mentioned_media.media_id(${item.externalId}){caption,username,permalink}`
      : `mentioned_comment.comment_id(${item.externalId}){text,username,media{permalink}}`;
    const result: JsonObject = await this.metaClient.get<JsonObject>(this.metaClient.igUserId, { fields: field });
    const mention: JsonObject = asJsonObject(inCaption ? result.mentioned_media : result.mentioned_comment);
    const text: string | null = stringOf(inCaption ? mention.caption : mention.text);
    if (!text) return null;
    return {
      text,
      author: stringOf(mention.username),
      permalink: stringOf(inCaption ? mention.permalink : asJsonObject(mention.media).permalink),
    };
  }
}
