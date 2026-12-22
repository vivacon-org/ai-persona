import classes from "@/features/inbox/styles/classes";
import type { InboxChannel, InboxIntent, InboxItem, InboxPlatform } from "@/features/inbox/types";
import { api } from "@/shared/api";
import { Badge, Button, Surface, type BadgeTone } from "@/shared/components";
import { useBusy } from "@/shared/hooks";
import { I18N_KEYS, tr, translateExternalText, type TranslationKey } from "@/shared/i18n";
import { joinClasses } from "@/shared/styles/join-classes";
import type { Notify, State } from "@/shared/types";
import { ago } from "@/shared/utils";
import { useState, type JSX } from "react";

export const PLATFORM_NAMES: Record<InboxPlatform, TranslationKey> = {
  instagram: I18N_KEYS.INSTAGRAM,
  facebook: I18N_KEYS.FACEBOOK,
  youtube: I18N_KEYS.YOUTUBE,
};
export const INTENT_NAMES: Record<InboxIntent, TranslationKey> = {
  lead: I18N_KEYS.INBOX_LEAD,
  question: I18N_KEYS.INBOX_QUESTION,
  spam: I18N_KEYS.INBOX_SPAM,
  other: I18N_KEYS.INBOX_OTHER,
};
const INTENT_TONES: Record<InboxIntent, BadgeTone> = {
  lead: "hot",
  question: "scheduled",
  spam: "failed",
  other: "neutral",
};

/** One comment or mention: what was said, the reply (written by hand or drafted by the AI), and what to do with it. */
export function InboxCard({
  item,
  channel,
  replyLimit,
  aiReady,
  notify,
  onChanged,
}: {
  item: InboxItem;
  /** The account it came from; undefined when it is no longer connected. */
  channel: InboxChannel | undefined;
  replyLimit: number;
  aiReady: boolean;
  notify: Notify;
  onChanged: () => void;
}): JSX.Element {
  const [text, setText]: State<string> = useState(item.draft ?? "");
  const [busy, run]: ReturnType<typeof useBusy> = useBusy();
  const url: string = `/api/inbox/${encodeURIComponent(item.id)}`;
  const act: (key: string, action: () => Promise<void>) => void = (key, action) =>
    void run(key, action, (message) => {
      notify(message, "error");
      onChanged();
    });

  const draft: () => void = () =>
    act("draft", async () => {
      const drafted: InboxItem = await api<InboxItem>(`${url}/draft`, { method: "POST" });
      setText(drafted.draft ?? "");
    });
  const send: () => void = () =>
    act("send", async () => {
      await api(`${url}/reply`, { method: "POST", json: { text } });
      notify(tr(I18N_KEYS.REPLY_SENT));
      onChanged();
    });
  const hide: () => void = () => {
    if (!confirm(tr(I18N_KEYS.HIDE_COMMENT_NETWORK_ONLY))) return;
    act("hide", async () => {
      await api(`${url}/hide`, { method: "POST" });
      notify(tr(I18N_KEYS.COMMENT_HIDDEN));
      onChanged();
    });
  };
  const setStatus: (status: "open" | "done") => void = (status) =>
    act("status", async () => {
      await api(url, { method: "PUT", json: { status } });
      onChanged();
    });

  const canReply: boolean = item.status === "open" && !!channel?.canReply;
  return (
    <Surface className={classes.inboxItem}>
      <div className={classes.row}>
        <b>{item.author ?? tr(I18N_KEYS.SOMEONE)}</b>
        <span className={joinClasses(classes.small, classes.muted)}>
          {tr(PLATFORM_NAMES[item.platform])} · {ago(item.receivedAt)}
        </span>
        {item.kind === "mention" && <Badge>{tr(I18N_KEYS.MENTION)}</Badge>}
        {item.intent !== "other" && <Badge tone={INTENT_TONES[item.intent]}>{tr(INTENT_NAMES[item.intent])}</Badge>}
        <span className={classes.grow} />
        {item.permalink && (
          <a className={classes.small} href={item.permalink} target="_blank" rel="noreferrer">
            {tr(I18N_KEYS.VIEW_ON_VALUE1, { value1: tr(PLATFORM_NAMES[item.platform]) })}
          </a>
        )}
      </div>
      <p className={joinClasses(classes.inboxText, !item.text && classes.muted)}>
        {item.text || tr(I18N_KEYS.TEXT_ARRIVES_NEXT_CHECK)}
      </p>
      {item.error && (
        <span className={joinClasses(classes.small, classes.errorText)}>{translateExternalText(item.error)}</span>
      )}
      {item.replyText && <p className={classes.inboxReply}>{item.replyText}</p>}
      {canReply && (
        <textarea
          className={classes.inboxAnswer}
          aria-label={tr(I18N_KEYS.YOUR_REPLY)}
          placeholder={tr(I18N_KEYS.WRITE_A_REPLY)}
          maxLength={replyLimit}
          value={text}
          disabled={busy === "send"}
          onChange={(event) => setText(event.target.value)}
        />
      )}
      {item.status === "open" && channel && !channel.canReply && (
        <span className={joinClasses(classes.small, classes.muted)}>{tr(I18N_KEYS.CONNECTION_READ_ONLY_COMMENTS)}</span>
      )}
      <div className={classes.row}>
        {canReply && (
          <>
            <Button variant="primary" disabled={!!busy || !text.trim()} onClick={send}>
              {busy === "send" ? tr(I18N_KEYS.SENDING) : tr(I18N_KEYS.SEND_REPLY)}
            </Button>
            {aiReady && item.text && (
              <Button disabled={!!busy} onClick={draft}>
                {busy === "draft" ? tr(I18N_KEYS.DRAFTING) : tr(I18N_KEYS.DRAFT_WITH_AI)}
              </Button>
            )}
          </>
        )}
        {item.status === "sending" && <span className={classes.muted}>{tr(I18N_KEYS.SENDING)}</span>}
        <span className={classes.grow} />
        {channel?.canHide && item.kind === "comment" && (item.status === "open" || item.status === "done") && (
          <Button variant="danger-quiet" disabled={!!busy} onClick={hide}>
            {tr(I18N_KEYS.HIDE_COMMENT)}
          </Button>
        )}
        {item.status === "open" && (
          <Button disabled={!!busy} onClick={() => setStatus("done")}>
            {tr(I18N_KEYS.MARK_AS_DONE)}
          </Button>
        )}
        {item.status === "done" && !item.replyText && (
          <Button disabled={!!busy} onClick={() => setStatus("open")}>
            {tr(I18N_KEYS.OPEN_AGAIN)}
          </Button>
        )}
      </div>
    </Surface>
  );
}
