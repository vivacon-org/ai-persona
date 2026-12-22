import type { InboxMessage } from "./inbox-message";

/** What a sync reads from one network. */
export type InboxFetch = {
  messages: InboxMessage[];
  /** Ids of comments the account wrote itself: never listed, and removed if a webhook brought them in. */
  own: string[];
};
