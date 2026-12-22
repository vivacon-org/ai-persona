import type { InboxMessage } from "./inbox-message";
import type { InboxPlatform } from "./inbox-platform";

/** One change a network's webhook reports. */
export type InboxEvent =
  | { type: "message"; message: InboxMessage }
  /** The account itself answered this comment, for example in the network's own app. */
  | { type: "answered"; platform: InboxPlatform; externalId: string }
  | { type: "removed"; platform: InboxPlatform; externalId: string };
