/** A network's id. Which ones exist is up to the server's plugins. */
export type InboxPlatform = string;
export type InboxIntent = "lead" | "question" | "spam" | "other";
export type InboxView = "open" | "done" | "hidden";

export type InboxItem = {
  id: string;
  platform: InboxPlatform;
  kind: "comment" | "mention";
  permalink: string | null;
  author: string | null;
  /** Empty until the next sync when the network only sent an id (Instagram mentions). */
  text: string;
  intent: InboxIntent;
  status: "open" | "sending" | "done" | "hidden";
  draft: string | null;
  replyText: string | null;
  error: string | null;
  receivedAt: number;
};

export type InboxChannel = { platform: InboxPlatform; name: string; canReply: boolean; canHide: boolean };

export type InboxData = {
  items: InboxItem[];
  /** The networks connected now. */
  channels: InboxChannel[];
  /** New comments are pushed as they are written; otherwise they arrive by the hourly check. */
  live: boolean;
  replyLimit: number;
};
