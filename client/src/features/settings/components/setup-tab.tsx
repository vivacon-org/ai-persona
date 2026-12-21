import classes from "@/features/settings/styles/classes";
import { joinClasses } from "@/shared/styles/join-classes";
import { I18N_KEYS, locale, tr } from "@/shared/i18n";
import { useSetup } from "@/features/settings/api/use-setup";
import type { State, TabProps } from "@/shared/types";
import { useState, type JSX } from "react";
import { ago, limitItems } from "@/shared/utils";
import { api } from "@/shared/api";
import type { Source } from "@/features/trends";
import type { Growth, HashtagSlot } from "@/features/settings/types";
import {
  Panel,
  LimitRow,
  Meter,
  TableScroll,
  PageHeader,
  Badge,
  Button,
  NativeSelect,
  StatusMessage,
} from "@/shared/components";
import { useBusy } from "@/shared/hooks";
import { KeysPanel } from "./keys-panel";
import { TuningPanel } from "./tuning-panel";
import { PersonaPanel } from "./persona-panel";
import { GrowthCell } from "./growth-cell";
import { AccountPanel } from "./account-panel";
import { LogsPanel } from "./logs-panel";

export function SetupTab({ notify, status, active, refresh }: TabProps): JSX.Element {
  const [name, setName]: State<string> = useState("");
  const [kind, setKind]: State<"account" | "hashtag"> = useState<"account" | "hashtag">("account");
  const [busy, run]: readonly [
    string | null,
    (key: string, action: () => Promise<void>, onError: (message: string) => void) => Promise<void>,
  ] = useBusy();
  const { data, refetch }: ReturnType<typeof useSetup> = useSetup(active, notify);
  const sources: Source[] = data?.sources ?? [];
  const slots: HashtagSlot[] = data?.hashtags ?? [];
  const growth: Growth[] = data?.growth ?? [];
  const onError: (message: string) => void = (message: string) => notify(message, "error");
  const used: number = status?.hashtagsThisWeek ?? slots.length;
  const add: (sourceKind: "account" | "hashtag", sourceName: string) => void = (
    sourceKind: "account" | "hashtag",
    sourceName: string,
  ) => {
    const tag: string = sourceName.replace(/^[@#]/, "").toLowerCase();
    if (sourceKind === "hashtag" && !slots.some((slot) => slot.name === tag)) {
      const free: string = slots[0] ? new Date(slots[0].freeAt).toLocaleString(locale()) : "";
      if (used >= 30) return notify(tr(I18N_KEYS.ALL_30_HASHTAG_SLOTS, { value1: free }), "error");
      if (
        used >= 25 &&
        !confirm(
          tr(I18N_KEYS.USES_1_LAST_HASHTAG, {
            value1: 30 - used,
            value2: tag,
          }),
        )
      )
        return;
    }
    run(
      "add",
      async () => {
        await api("/api/sources", { json: { kind: sourceKind, name: sourceName } });
        setName(""); // only after it worked, so a typo can be fixed
        await refetch();
        refresh();
        notify(
          tr(I18N_KEYS.WATCHING_FETCHING_POSTS_BACKGROUND, {
            value1: sourceKind === "account" ? "@" : "#",
            value2: tag,
          }),
        );
      },
      onError,
    );
  };
  const growthOf: (id: string) => Growth | undefined = (id: string) => growth.find((entry) => entry.sourceId === id);

  return (
    <section>
      <PageHeader title={tr(I18N_KEYS.SETTINGS)} description={tr(I18N_KEYS.WHAT_APP_WATCHES_HASHTAG)} />
      <Panel
        id="watch"
        title={tr(I18N_KEYS.WHAT_WE_WATCH)}
        keepExtra
        extra={
          <span className={joinClasses(classes.muted, classes.small)}>
            {sources.filter((source) => source.active).length} {tr(I18N_KEYS.ACTIVE_LOWERCASE)}
          </span>
        }
      >
        <p className={joinClasses(classes.muted, classes.small)}>
          {tr(I18N_KEYS.ACCOUNTS_MUST_BUSINESS_CREATOR)} {status?.accountEveryHours ?? "?"}{" "}
          {tr(I18N_KEYS.H_AND_HASHTAGS_EVERY)} {status?.hashtagEveryHours ?? "?"} {tr(I18N_KEYS.H_POSTS_ACCOUNTS_RANK)}{" "}
          {status?.accountPriority ?? "?"}
          {tr(I18N_KEYS.HIGHER_TRENDS_PAUSE_HIDES)}
        </p>
        <div className={classes.row}>
          <NativeSelect<"account" | "hashtag">
            aria-label={tr(I18N_KEYS.SOURCE_TYPE)}
            value={kind}
            onChange={setKind}
            options={[
              { value: "account", label: tr(I18N_KEYS.ACCOUNT) },
              { value: "hashtag", label: tr(I18N_KEYS.HASHTAG) },
            ]}
          />
          <input
            className={classes.grow}
            placeholder={
              kind === "account" ? tr(I18N_KEYS.USERNAME_INSTAGRAM_COM_LINK) : tr(I18N_KEYS.HASHTAG_WITH_HASH)
            }
            value={name}
            onChange={(event) => setName(event.target.value)}
            onKeyDown={(event) => event.key === "Enter" && name && !busy && add(kind, name)}
          />
          <Button variant="primary" disabled={!name || !!busy} onClick={() => add(kind, name)}>
            {busy === "add" ? tr(I18N_KEYS.ADDING) : tr(I18N_KEYS.ADD)}
          </Button>
        </div>
        <TableScroll label={tr(I18N_KEYS.WHAT_WE_WATCH)}>
          <table className={classes.sourcesTable}>
            <tbody>
              {sources.map((source) => (
                <tr key={source.id} className={source.active ? "" : classes.off}>
                  <td>
                    {source.kind === "account" ? "@" : "#"}
                    {source.name}
                  </td>
                  <td className={joinClasses(classes.small, classes.muted)}>
                    {source.lastFetchedAt
                      ? tr(I18N_KEYS.FETCHED) + " " + ago(source.lastFetchedAt)
                      : tr(I18N_KEYS.NOT_FETCHED_YET)}
                  </td>
                  <td className={classes.small}>
                    {source.kind === "account"
                      ? (() => {
                          const sourceGrowth: Growth | undefined = growthOf(source.id);
                          return sourceGrowth ? <GrowthCell g={sourceGrowth} /> : <GrowthCell />;
                        })()
                      : null}
                  </td>
                  <td className={joinClasses(classes.small, classes.errorText)}>{source.lastError}</td>
                  <td className={classes.right}>
                    <Button
                      disabled={!!busy}
                      onClick={() =>
                        run(
                          "t" + source.id,
                          async () => {
                            await api(`/api/sources/${encodeURIComponent(source.id)}`, {
                              method: "PATCH",
                              json: { active: !source.active },
                            });
                            await refetch();
                            refresh();
                          },
                          onError,
                        )
                      }
                    >
                      {busy === "t" + source.id ? "…" : source.active ? tr(I18N_KEYS.PAUSE) : tr(I18N_KEYS.RESUME)}
                    </Button>
                    <Button
                      variant="danger"
                      disabled={!!busy}
                      onClick={() => {
                        if (
                          !confirm(
                            tr(I18N_KEYS.REMOVE_POSTS_TRENDS_REMOVED, {
                              value1: source.kind === "account" ? "@" : "#",
                              value2: source.name,
                            }),
                          )
                        )
                          return;
                        run(
                          "d" + source.id,
                          async () => {
                            const result: { removedPosts: number } = await api<{ removedPosts: number }>(
                              `/api/sources/${encodeURIComponent(source.id)}`,
                              { method: "DELETE" },
                            );
                            await refetch();
                            refresh();
                            notify(tr(I18N_KEYS.REMOVED_POSTS_TRENDS, { value1: result.removedPosts }));
                          },
                          onError,
                        );
                      }}
                    >
                      {tr(I18N_KEYS.REMOVE)}
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableScroll>
      </Panel>
      <Panel
        id="hashtags"
        title={tr(I18N_KEYS.HASHTAG_BUDGET)}
        keepExtra
        extra={
          <span className={joinClasses(classes.muted, classes.small)}>
            {Math.max(0, 30 - used)} {tr(I18N_KEYS.OF_30_LEFT)}
          </span>
        }
      >
        <Meter label={tr(I18N_KEYS.WEEKLY_HASHTAG_LIMIT)} used={used} max={30} />
        <div className={classes.budgetLine}>
          <span>
            <b>{Math.max(0, 30 - used)}</b> {tr(I18N_KEYS.NEW_HASHTAGS_LEFT)}
          </span>
          {slots[0] && (
            <span className={classes.muted}>
              {tr(I18N_KEYS.NEXT_SLOT_FREES)}{" "}
              {new Date(slots[0].freeAt).toLocaleDateString(locale(), {
                weekday: "short",
                day: "numeric",
                month: "short",
              })}
            </span>
          )}
          <span className={classes.muted}>{tr(I18N_KEYS.RE_ADDING_HASHTAG_LIST)}</span>
        </div>
        {slots.length > 0 && (
          <details className={classes.fold}>
            <summary>
              {tr(I18N_KEYS.SHOW_WHICH_HASHTAGS_HOLD)}
              {slots.length})
            </summary>
            <TableScroll label={tr(I18N_KEYS.HASHTAG_BUDGET)}>
              <table className={joinClasses(classes.small, classes.hashtagTable)}>
                <tbody>
                  {slots.map((slot) => (
                    <tr key={slot.name}>
                      <td>
                        #{slot.name}
                        {sources.some((source) => source.kind === "hashtag" && source.name === slot.name) ? (
                          <Badge tone="published" status>
                            {" "}
                            {tr(I18N_KEYS.WATCHED)}
                          </Badge>
                        ) : (
                          <span className={joinClasses(classes.muted, classes.statusLabel)}>
                            {" "}
                            {tr(I18N_KEYS.NOT_WATCHED)}
                          </span>
                        )}
                      </td>
                      <td className={classes.muted}>
                        {tr(I18N_KEYS.LAST_READ)} {ago(slot.lastUsedAt)}
                      </td>
                      <td className={joinClasses(classes.right, classes.muted)}>
                        {tr(I18N_KEYS.SLOT_FREE)}{" "}
                        {new Date(slot.freeAt).toLocaleDateString(locale(), {
                          weekday: "short",
                          day: "numeric",
                          month: "short",
                        })}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </TableScroll>
          </details>
        )}
      </Panel>
      <PersonaPanel notify={notify} active={active} />
      <TuningPanel notify={notify} refresh={refresh} active={active}>
        {status && (
          <div className={classes.limitList} style={{ marginBottom: 14 }}>
            {limitItems(status)
              .filter(
                (item) =>
                  item.name !== tr(I18N_KEYS.HASHTAGS) &&
                  !item.name.toLowerCase().includes("meta") &&
                  !item.name.toLowerCase().includes("gemini"),
              )
              .map((item) => (
                <LimitRow key={item.name} item={item} detailed />
              ))}
          </div>
        )}
      </TuningPanel>
      <KeysPanel
        notify={notify}
        refresh={refresh}
        active={active}
        metaLimits={
          status ? (
            limitItems(status)
              .filter((item) => item.name.toLowerCase().includes("meta"))
              .map((item) => <LimitRow key={item.name} item={item} detailed />)
          ) : (
            <StatusMessage tone="loading" />
          )
        }
        geminiLimits={
          status
            ? limitItems(status)
                .filter((item) => item.name.toLowerCase().includes("gemini"))
                .map((item) => <LimitRow key={item.name} item={item} detailed />)
            : null
        }
      />
      <LogsPanel notify={notify} active={active} />
      <AccountPanel />
    </section>
  );
}
