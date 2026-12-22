/** open: waits for the user. sending: a reply is on its way. done: answered or dismissed. hidden: hidden on the network. */
export type InboxStatus = "open" | "sending" | "done" | "hidden";

/** The lists the Inbox tab shows ("sending" is listed with "open"). */
export const INBOX_VIEWS = ["open", "done", "hidden"] as const;
export type InboxView = (typeof INBOX_VIEWS)[number];
