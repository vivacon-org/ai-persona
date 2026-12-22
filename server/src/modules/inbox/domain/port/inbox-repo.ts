import type { InboxItem } from "@/modules/inbox/domain/entity/inbox-item";
import type { InboxPlatform } from "@/modules/inbox/domain/valueobject/inbox-platform";
import type { InboxStatus, InboxView } from "@/modules/inbox/domain/valueobject/inbox-status";

export interface InboxRepo {
  list(view: InboxView, limit: number): Promise<InboxItem[]>;
  find(id: string): Promise<InboxItem | null>;
  /** Open and sending items. */
  openCount(): Promise<number>;
  /** Adds new items and refreshes known ones; what the user did with an item (status, draft, reply) is kept. */
  save(items: InboxItem[]): Promise<void>;
  /** Changes the status only if it is `from` now; false when somebody else was first. */
  move(id: string, from: InboxStatus, to: InboxStatus, now: number): Promise<boolean>;
  /** Closes open items (answered outside the app). */
  close(ids: string[], now: number): Promise<void>;
  remove(ids: string[]): Promise<void>;
  setDraft(id: string, draft: string, now: number): Promise<void>;
  /** The reply went out: done. */
  replied(id: string, text: string, replyId: string | null, now: number): Promise<void>;
  /** The reply did not go out: open again, with the text kept as the draft. */
  failed(id: string, text: string, error: string, now: number): Promise<void>;
  /** Reopens replies cut off while sending. */
  releaseStuck(before: number, error: string, now: number): Promise<void>;
  /** Which of these network ids are replies this app sent. */
  sentReplies(platform: InboxPlatform, externalIds: string[]): Promise<Set<string>>;
  /** Mentions still without text, newest first. */
  unfilled(limit: number): Promise<InboxItem[]>;
  prune(before: number): Promise<void>;
}
