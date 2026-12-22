import type { InboxPlatform } from "./inbox-platform";

/** A comment or mention as a network reports it. */
export type InboxMessage = {
  platform: InboxPlatform;
  kind: "comment" | "mention";
  /** The network's id of the comment (or of the post, for a mention in a caption). */
  externalId: string;
  /** The comment this one answers; null for a top-level comment. */
  parentId: string | null;
  postId: string | null;
  permalink: string | null;
  author: string | null;
  /** Empty when the network only sends an id (Instagram mentions); filled in at the next sync. */
  text: string;
  at: number;
  /** The account already answered it, for example in the network's own app. */
  answered: boolean;
};
