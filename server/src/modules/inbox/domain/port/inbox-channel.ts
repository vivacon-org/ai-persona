import type { InboxItem } from "@/modules/inbox/domain/entity/inbox-item";
import type { InboxFetch } from "@/modules/inbox/domain/valueobject/inbox-fetch";
import type { InboxPlatform } from "@/modules/inbox/domain/valueobject/inbox-platform";

/** One connected account's comments on one network. A plugin provides one per network it covers. */
export interface InboxChannel {
  readonly platform: InboxPlatform;
  readonly name: string;
  /** The connection may post replies; false when it can only read (the user then answers on the network). */
  readonly canReply: boolean;
  readonly canHide: boolean;
  ready(): Promise<boolean>;
  /** Whether a webhook event for this account id is about the account connected now. */
  owns(accountId: string): boolean;
  /** Comments on the latest posts. */
  recent(): Promise<InboxFetch>;
  /** Posts a public reply and returns its id. */
  reply(item: InboxItem, text: string): Promise<string | null>;
  hide(item: InboxItem): Promise<void>;
  /** Reads a message the webhook only gave an id for; null when it is gone. */
  fill(item: InboxItem): Promise<{ text: string; author: string | null; permalink: string | null } | null>;
}
