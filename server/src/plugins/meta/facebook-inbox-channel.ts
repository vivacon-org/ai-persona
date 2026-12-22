import type { InboxChannel, InboxFetch, InboxItem, InboxMessage } from "@/modules/inbox";
import { asJsonObject } from "@/modules/shared/domain/util/json-object";
import type { JsonObject } from "@/modules/shared/domain/valueobject/json-value";
import { MetaError } from "@/modules/shared/infra/client/meta-error";
import type { MetaClient } from "@/modules/shared/infra/client/model/meta-client";
import { INBOX_PAGE, rowsOf, sendReply, stringOf } from "./meta-comment-payload";

/** Comments on the tenant's Facebook Page. */
export class FacebookInboxChannel implements InboxChannel {
  readonly platform: "facebook" = "facebook" as const;
  readonly canReply: boolean = true;
  readonly canHide: boolean = true;
  private token: string | null = null;

  constructor(
    private metaClient: MetaClient,
    private pageId: string,
  ) {}

  async ready(): Promise<boolean> {
    return this.metaClient.configured && this.pageId !== "";
  }

  owns(accountId: string): boolean {
    return this.pageId !== "" && accountId === this.pageId;
  }

  async recent(): Promise<InboxFetch> {
    const own: string[] = [];
    const fields: string = "id,message,from,created_time,permalink_url";
    const feed: JsonObject = await this.metaClient.get<JsonObject>(
      `${this.pageId}/published_posts`,
      {
        fields: `id,comments.limit(${INBOX_PAGE.comments}).order(reverse_chronological){${fields},comments.limit(${INBOX_PAGE.replies}){${fields}}}`,
        limit: INBOX_PAGE.posts,
      },
      await this.pageToken(),
    );
    const messages: InboxMessage[] = rowsOf(feed).flatMap((post) => {
      const isOwn = (comment: JsonObject): boolean => asJsonObject(comment.from).id === this.pageId;
      const message = (comment: JsonObject, parentId: string | null): InboxMessage[] => {
        const id: string | null = stringOf(comment.id);
        if (!id) return [];
        if (isOwn(comment)) {
          own.push(id);
          return [];
        }
        return [
          {
            platform: "facebook",
            kind: "comment",
            externalId: id,
            parentId,
            postId: stringOf(post.id),
            permalink: stringOf(comment.permalink_url),
            author: stringOf(asJsonObject(comment.from).name),
            text: stringOf(comment.message) ?? "",
            at: Date.parse(String(comment.created_time)) || 0,
            answered: rowsOf(comment.comments).some(isOwn),
          },
        ];
      };
      return rowsOf(post.comments).flatMap((comment) => [
        ...message(comment, null),
        ...rowsOf(comment.comments).flatMap((reply) => message(reply, stringOf(comment.id))),
      ]);
    });
    return { messages, own };
  }

  async reply(item: InboxItem, text: string): Promise<string | null> {
    const token: string = await this.pageToken();
    return sendReply("Facebook", () =>
      this.metaClient.post<JsonObject>(`${item.externalId}/comments`, { message: text }, token),
    );
  }

  async hide(item: InboxItem): Promise<void> {
    await this.metaClient.post(item.externalId, { is_hidden: "true" }, await this.pageToken());
  }

  /** The webhook sends Page comments with their text: nothing to fill in. */
  async fill(): Promise<null> {
    return null;
  }

  private async pageToken(): Promise<string> {
    if (this.token) return this.token;
    const { access_token } = await this.metaClient.get(this.pageId, { fields: "access_token" });
    if (!access_token) throw new MetaError("Meta did not return a Facebook Page access token.");
    this.token = access_token;
    return access_token;
  }
}
