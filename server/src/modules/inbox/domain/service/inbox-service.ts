import type { InboxItem } from "@/modules/inbox/domain/entity/inbox-item";
import type { InboxChannel } from "@/modules/inbox/domain/port/inbox-channel";
import type { InboxRepo } from "@/modules/inbox/domain/port/inbox-repo";
import type { ReplyWriter } from "@/modules/inbox/domain/port/reply-writer";
import type { InboxEvent } from "@/modules/inbox/domain/valueobject/inbox-event";
import { INBOX_LIMITS } from "@/modules/inbox/domain/valueobject/inbox-limits";
import type { InboxMessage } from "@/modules/inbox/domain/valueobject/inbox-message";
import type { InboxPlatform } from "@/modules/inbox/domain/valueobject/inbox-platform";
import type { InboxView } from "@/modules/inbox/domain/valueobject/inbox-status";
import { DAY, type Clock } from "@/modules/shared/domain/port/clock";
import type { Log } from "@/modules/shared/domain/port/logger";
import type { CharacterProvider } from "@/modules/shared/domain/port/character-provider";
import { errorMessage } from "@/modules/shared/domain/util/error-message";
import { DomainError } from "@/modules/shared/domain/valueobject/domain-error";
import { offerReplyNote, type OffersService } from "@/modules/offers";
import { triage } from "./triage";

const CUT_OFF: string = "The reply was cut off. Check the post before sending it again.";

export type InboxServiceDeps = {
  inboxRepo: InboxRepo;
  /** Every enabled plugin's networks. */
  channels: readonly InboxChannel[];
  replyWriter: ReplyWriter;
  characterProvider: CharacterProvider;
  offersService: OffersService;
  clock: Clock;
};

/**
 * Comments and mentions of every connected account in one list. They arrive by webhook (at once) or by sync (hourly
 * and on Refresh). A reply only ever goes out when the user sends it.
 */
export class InboxService {
  constructor(private deps: InboxServiceDeps) {}

  list(view: InboxView): Promise<InboxItem[]> {
    return this.deps.inboxRepo.list(view, INBOX_LIMITS.list);
  }

  openCount(): Promise<number> {
    return this.deps.inboxRepo.openCount();
  }

  /** The networks connected now and what can be done on each. */
  async channels(): Promise<{ platform: InboxPlatform; name: string; canReply: boolean; canHide: boolean }[]> {
    const ready: InboxChannel[] = await this.readyChannels();
    return ready.map(({ platform, name, canReply, canHide }) => ({ platform, name, canReply, canHide }));
  }

  /** Webhook events for one provider account. Events for an account that is no longer the connected one are dropped. */
  async receive(accountId: string, events: readonly InboxEvent[]): Promise<void> {
    const platforms: Set<InboxPlatform> = new Set(
      this.deps.channels.filter((channel) => channel.owns(accountId)).map((channel) => channel.platform),
    );
    const messages: InboxMessage[] = [];
    const answered: string[] = [];
    const removed: string[] = [];
    for (const event of events) {
      if (event.type === "message") {
        if (platforms.has(event.message.platform)) messages.push(event.message);
      } else if (platforms.has(event.platform)) {
        (event.type === "answered" ? answered : removed).push(itemId(event.platform, event.externalId));
      }
    }
    // Our own reply comes back as an event too, and may not say it is ours.
    const sent: Set<string> = new Set();
    for (const platform of platforms) {
      const ids: string[] = messages.filter((one) => one.platform === platform).map((one) => one.externalId);
      for (const id of await this.deps.inboxRepo.sentReplies(platform, ids)) sent.add(itemId(platform, id));
    }
    await this.save(messages.filter((one) => !sent.has(itemId(one.platform, one.externalId))));
    await this.deps.inboxRepo.close(answered, this.deps.clock.now());
    await this.deps.inboxRepo.remove(removed);
  }

  /** Fetches recent comments of every connected network; one that fails never stops the others. */
  async sync(log: Log): Promise<{ failed: { platform: InboxPlatform; message: string }[] }> {
    const { inboxRepo, clock } = this.deps;
    const now: number = clock.now();
    await inboxRepo.releaseStuck(now - INBOX_LIMITS.sendingMinutes * 60_000, CUT_OFF, now);
    const failed: { platform: InboxPlatform; message: string }[] = [];
    const channels: InboxChannel[] = await this.readyChannels();
    for (const channel of channels) {
      try {
        const { messages, own } = await channel.recent();
        await this.save(messages);
        await inboxRepo.remove(own.map((id) => itemId(channel.platform, id)));
      } catch (error) {
        failed.push({ platform: channel.platform, message: errorMessage(error) });
        log.warn(`Inbox ${channel.platform}: ${errorMessage(error)}`);
      }
    }
    for (const item of await inboxRepo.unfilled(INBOX_LIMITS.mentions)) {
      const channel: InboxChannel | undefined = channels.find((candidate) => candidate.platform === item.platform);
      if (!channel) continue;
      try {
        const filled = await channel.fill(item);
        if (filled) await inboxRepo.save([{ ...item, ...filled, intent: triage(filled.text), updatedAt: now }]);
        else await inboxRepo.remove([item.id]);
      } catch (error) {
        log.warn(`Inbox mention: ${errorMessage(error)}`);
      }
    }
    return { failed };
  }

  async draft(id: string): Promise<InboxItem> {
    const item: InboxItem = await this.require(id);
    if (!item.text.trim()) throw new DomainError("This comment has no text to answer yet.", "invalid");
    const draft: string = await this.deps.replyWriter.suggest({
      persona: await this.deps.characterProvider.profile(),
      platform: item.platform,
      author: item.author,
      comment: item.text,
      offers: offerReplyNote(await this.deps.offersService.publicOffers()),
    });
    await this.deps.inboxRepo.setDraft(id, draft.trim().slice(0, INBOX_LIMITS.reply), this.deps.clock.now());
    return this.require(id);
  }

  /** Posts the user's reply. The item is claimed first, so two clicks or two tabs never send it twice. */
  async reply(id: string, text: string): Promise<InboxItem> {
    const { inboxRepo, clock } = this.deps;
    const message: string = text.trim();
    if (!message) throw new DomainError("Write a reply first.", "invalid");
    if (message.length > INBOX_LIMITS.reply)
      throw new DomainError(`Too long: max ${INBOX_LIMITS.reply} characters`, "invalid");
    const item: InboxItem = await this.require(id);
    const channel: InboxChannel = await this.channelOf(item);
    if (!channel.canReply)
      throw new DomainError("This connection can only read comments. Answer on the network itself.", "invalid");
    if (!(await inboxRepo.move(id, "open", "sending", clock.now())))
      throw new DomainError("This comment was already answered or closed.", "conflict");
    let replyId: string | null;
    try {
      replyId = await channel.reply(item, message);
    } catch (error) {
      await inboxRepo.failed(id, message, errorMessage(error), clock.now());
      throw error;
    }
    await inboxRepo.replied(id, message, replyId, clock.now());
    // The event about this reply may have been faster than the answer to the request.
    if (replyId) await inboxRepo.remove([itemId(item.platform, replyId)]);
    return this.require(id);
  }

  /** Hides the comment on the network, for everyone but its author. */
  async hide(id: string): Promise<InboxItem> {
    const item: InboxItem = await this.require(id);
    const channel: InboxChannel = await this.channelOf(item);
    if (!channel.canHide || item.kind !== "comment")
      throw new DomainError("This comment cannot be hidden from here.", "invalid");
    if (item.status === "sending" || item.status === "hidden")
      throw new DomainError("This comment is being answered or already hidden.", "conflict");
    await channel.hide(item);
    await this.deps.inboxRepo.move(id, item.status, "hidden", this.deps.clock.now());
    return this.require(id);
  }

  /** Dismisses an item without answering, or opens it again. */
  async setStatus(id: string, status: "open" | "done"): Promise<InboxItem> {
    await this.require(id);
    const from: "open" | "done" = status === "open" ? "done" : "open";
    if (!(await this.deps.inboxRepo.move(id, from, status, this.deps.clock.now())))
      throw new DomainError("This comment changed in the meantime. Refresh the inbox.", "conflict");
    return this.require(id);
  }

  prune(before: number): Promise<void> {
    return this.deps.inboxRepo.prune(before);
  }

  private async save(messages: readonly InboxMessage[]): Promise<void> {
    const now: number = this.deps.clock.now();
    const oldest: number = now - INBOX_LIMITS.syncDays * DAY;
    const items: InboxItem[] = messages
      .filter((message) => message.at >= oldest)
      .map(({ answered, at, ...message }) => ({
        ...message,
        id: itemId(message.platform, message.externalId),
        text: message.text.slice(0, INBOX_LIMITS.text),
        intent: triage(message.text),
        status: answered ? "done" : "open",
        draft: null,
        replyText: null,
        replyId: null,
        error: null,
        receivedAt: at,
        updatedAt: now,
      }));
    await this.deps.inboxRepo.save(items);
  }

  private async readyChannels(): Promise<InboxChannel[]> {
    const ready: boolean[] = await Promise.all(this.deps.channels.map((channel) => channel.ready().catch(() => false)));
    return this.deps.channels.filter((_channel, index) => ready[index]);
  }

  private async channelOf(item: InboxItem): Promise<InboxChannel> {
    const channel: InboxChannel | undefined = (await this.readyChannels()).find(
      (candidate) => candidate.platform === item.platform,
    );
    if (!channel) throw new DomainError("Connect this account again in Settings first.", "unavailable");
    return channel;
  }

  private async require(id: string): Promise<InboxItem> {
    const item: InboxItem | null = await this.deps.inboxRepo.find(id);
    if (!item) throw new DomainError("This comment is no longer in the inbox.", "not_found");
    return item;
  }
}

function itemId(platform: InboxPlatform, externalId: string): string {
  return `${platform}:${externalId}`;
}
