import type { InboxIntent } from "@/modules/inbox/domain/valueobject/inbox-intent";
import type { InboxPlatform } from "@/modules/inbox/domain/valueobject/inbox-platform";
import type { InboxStatus } from "@/modules/inbox/domain/valueobject/inbox-status";

export type InboxItem = {
  /** "<platform>:<externalId>" */
  id: string;
  platform: InboxPlatform;
  kind: "comment" | "mention";
  externalId: string;
  parentId: string | null;
  postId: string | null;
  permalink: string | null;
  author: string | null;
  text: string;
  intent: InboxIntent;
  status: InboxStatus;
  /** The AI's suggestion, for the user to edit and send. */
  draft: string | null;
  replyText: string | null;
  replyId: string | null;
  /** Why the last reply did not go out. */
  error: string | null;
  receivedAt: number;
  updatedAt: number;
};
