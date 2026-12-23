import classes from "@/features/inbox/styles/classes";
import { useInbox } from "@/features/inbox/api/use-inbox";
import type { InboxIntent, InboxItem, InboxPlatform, InboxView } from "@/features/inbox/types";
import { api } from "@/shared/api";
import { FeatureNotice, FilterGroup, PageHeader, RefreshBar, RefreshButton, StatusMessage } from "@/shared/components";
import { useBusy } from "@/shared/hooks";
import { I18N_KEYS, tr } from "@/shared/i18n";
import { joinClasses } from "@/shared/styles/join-classes";
import type { State, TabProps } from "@/shared/types";
import { featureReady, networkName } from "@/shared/utils";
import { useState, type JSX } from "react";
import { INTENT_NAMES, InboxCard } from "./inbox-card";

const INTENTS: readonly InboxIntent[] = ["lead", "question", "other", "spam"];

/** Comments and mentions of every connected account in one place, to answer without opening each app. */
export function InboxTab({ notify, active, status, refresh, go }: TabProps): JSX.Element {
  const [view, setView]: State<InboxView> = useState<InboxView>("open");
  const [intent, setIntent]: State<InboxIntent | "all"> = useState<InboxIntent | "all">("all");
  const [platform, setPlatform]: State<InboxPlatform | "all"> = useState<InboxPlatform | "all">("all");
  const { data, refetch }: ReturnType<typeof useInbox> = useInbox(view, active, notify);
  const [busy, run]: ReturnType<typeof useBusy> = useBusy();
  const nameOf: (id: InboxPlatform) => string = (id) =>
    data?.channels.find((channel) => channel.platform === id)?.name ?? networkName(status, id);
  const changed: () => void = () => {
    void refetch();
    refresh();
  };
  const sync: () => void = () =>
    void run(
      "sync",
      async () => {
        const { failed } = await api<{ failed: { platform: InboxPlatform; message: string }[] }>("/api/inbox/sync", {
          method: "POST",
        });
        const [first] = failed;
        if (first) notify(`${nameOf(first.platform)}: ${first.message}`, "error");
        refresh();
        await refetch();
      },
      (message) => notify(message, "error"),
    );

  const items: InboxItem[] = data?.items ?? [];
  const ofPlatform: InboxItem[] = platform === "all" ? items : items.filter((item) => item.platform === platform);
  const shown: InboxItem[] = intent === "all" ? ofPlatform : ofPlatform.filter((item) => item.intent === intent);
  const platforms: InboxPlatform[] = [...new Set(items.map((item) => item.platform))].sort();

  return (
    <section>
      <PageHeader title={tr(I18N_KEYS.INBOX)} description={tr(I18N_KEYS.COMMENTS_MENTIONS_ALL_ACCOUNTS)}>
        <RefreshButton refreshing={Boolean(busy)} disabled={!data?.channels.length} onClick={sync} />
      </PageHeader>
      <RefreshBar refreshing={Boolean(busy)} />
      {!data ? (
        <StatusMessage tone="loading" />
      ) : (
        <>
          <FeatureNotice status={status} feature="inbox" go={go} />
          {data.channels.length > 0 && (
            <p className={joinClasses(classes.small, classes.muted)}>
              {data.channels.map((channel) => channel.name).join(" · ")}
              {" — "}
              {tr(data.live ? I18N_KEYS.NEW_COMMENTS_ARRIVE_WITHIN : I18N_KEYS.NEW_COMMENTS_CHECKED_EVERY)}
            </p>
          )}
          <div className={classes.filterRows}>
            <FilterGroup
              label={tr(I18N_KEYS.INBOX)}
              value={view}
              onChange={setView}
              options={[
                { value: "open", label: tr(I18N_KEYS.TO_ANSWER) },
                { value: "done", label: tr(I18N_KEYS.DONE) },
                { value: "hidden", label: tr(I18N_KEYS.INBOX_HIDDEN) },
              ]}
            />
            {items.length > 0 && (
              <FilterGroup
                label={tr(I18N_KEYS.KIND_OF_COMMENT)}
                value={intent}
                onChange={setIntent}
                options={[
                  { value: "all", label: tr(I18N_KEYS.ALL), count: ofPlatform.length },
                  ...INTENTS.map((value) => ({
                    value,
                    label: tr(INTENT_NAMES[value]),
                    count: ofPlatform.filter((item) => item.intent === value).length,
                  })),
                ]}
              />
            )}
            {platforms.length > 1 && (
              <FilterGroup
                label={tr(I18N_KEYS.NETWORK)}
                value={platform}
                onChange={setPlatform}
                options={[
                  { value: "all", label: tr(I18N_KEYS.ALL) },
                  ...platforms.map((value) => ({ value, label: nameOf(value) })),
                ]}
              />
            )}
          </div>
          {shown.length === 0 ? (
            <StatusMessage>{tr(I18N_KEYS.NOTHING_HERE)}</StatusMessage>
          ) : (
            <div className={classes.inboxList}>
              {shown.map((item) => (
                <InboxCard
                  key={item.id}
                  item={item}
                  channel={data.channels.find((channel) => channel.platform === item.platform)}
                  replyLimit={data.replyLimit}
                  network={nameOf(item.platform)}
                  aiReady={featureReady(status, "text-ai")}
                  notify={notify}
                  onChanged={changed}
                />
              ))}
            </div>
          )}
        </>
      )}
    </section>
  );
}
