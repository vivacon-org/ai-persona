import classes from "@/features/today/styles/classes";
import { joinClasses } from "@/shared/styles/join-classes";
import type { RankedPost } from "@/features/trends";
import { I18N_KEYS, locale, tr } from "@/shared/i18n";
import type { MetricsRow, Publication } from "@/features/publishing";
import { MediaThumbnail, LimitRow, PageHeader, Surface, Badge, Button, StatusMessage } from "@/shared/components";
import { postPreviews, ago, compact, limitItems, HOT } from "@/shared/utils";
import { PublicationStatus } from "@/shared/enums";
import { useToday } from "@/features/today/api/use-today";
import type { Tab, TabProps, LimitItem } from "@/shared/types";
import type { JSX } from "react";

/** Home screen: what needs you next, hot trends, quotas and how her last posts did. */
export function TodayTab({ go, status, counts, active, notify }: TabProps): JSX.Element {
  const { data }: ReturnType<typeof useToday> = useToday(active, notify);
  const hot: RankedPost[] | null = data?.trends.filter((post) => post.boost >= HOT).slice(0, 4) ?? null;
  const publications: Publication[] = data?.publications ?? [];
  const metrics: MetricsRow[] = data?.insights ?? [];

  const todo: [number, string, Tab][] = counts
    ? [
        [counts.failed, tr(I18N_KEYS.POST_S_FAILED_CHECK), "publish"],
        [counts.inbox, tr(I18N_KEYS.COMMENT_S_ANSWER), "inbox"],
        [counts.toReview, tr(I18N_KEYS.FLOW_IMAGE_S_REVIEW), "candidates"],
        [counts.ready, tr(I18N_KEYS.GOOD_IMAGE_S_NOT), "candidates"],
        [counts.drafts, tr(I18N_KEYS.DRAFT_POST_S_FINISH), "publish"],
        [counts.needPrompt, tr(I18N_KEYS.POST_IDEA_S_NEED), "candidates"],
        [counts.needImages, tr(I18N_KEYS.PROMPT_S_WAITING_FLOW), "candidates"],
      ]
    : [];
  const open: [number, string, Tab][] = todo.filter(([count]) => count > 0);
  const week: number = Date.now() - 7 * 86_400_000;
  const postedThisWeek: number = publications.filter(
    (publication) => publication.status === PublicationStatus.PUBLISHED && (publication.publishedAt ?? 0) >= week,
  ).length;
  const next: Publication | undefined = publications
    .filter((publication) => publication.status === PublicationStatus.SCHEDULED && publication.scheduledAt)
    .sort((first, second) => first.scheduledAt! - second.scheduledAt! || first.id.localeCompare(second.id))[0];
  const latest: Map<string, MetricsRow> = new Map<string, MetricsRow>();
  for (const row of metrics) if (!row.error) latest.set(row.publicationId, row);
  const reach: number = [...latest.values()].reduce((sum, row) => sum + (row.reach ?? 0), 0);

  return (
    <section>
      <PageHeader title={tr(I18N_KEYS.TODAY)} description={tr(I18N_KEYS.WHAT_NEEDS_YOU_NEXT)} />
      <div className={classes.today}>
        <Surface>
          <h2>{tr(I18N_KEYS.NEXT_STEPS)}</h2>
          {!counts ? (
            <StatusMessage tone="loading" />
          ) : open.length === 0 ? (
            <p className={classes.muted}>
              {tr(I18N_KEYS.NOTHING_WAITING_PICK_TREND)}{" "}
              <Button variant="link" onClick={() => go("trends")}>
                {tr(I18N_KEYS.OPEN_TRENDS)}
              </Button>
            </p>
          ) : (
            <ul className={classes.todo}>
              {open.map(([count, text, tab]) => (
                <li key={text}>
                  <Button variant="link" onClick={() => go(tab)}>
                    <b>{count}</b> {text} →
                  </Button>
                </li>
              ))}
            </ul>
          )}
          <p className={joinClasses(classes.small, classes.muted)}>
            {tr(I18N_KEYS.POSTED_THIS_WEEK)} {postedThisWeek}.{" "}
            {next ? (
              <>
                {tr(I18N_KEYS.NEXT_SCHEDULED)} {new Date(next.scheduledAt!).toLocaleString(locale())}.
              </>
            ) : counts?.scheduled === 0 ? (
              tr(I18N_KEYS.NOTHING_SCHEDULED)
            ) : (
              ""
            )}
          </p>
        </Surface>
        <Surface>
          <h2>{tr(I18N_KEYS.LIMITS)}</h2>
          {status ? (
            (() => {
              const items: LimitItem[] = limitItems(status);
              const alerts: LimitItem[] = items.filter((item) => item.level !== "ok");
              return alerts.length ? (
                <>
                  {alerts.map((item) => (
                    <LimitRow key={item.name} item={item} />
                  ))}
                  <Button variant="link" className={classes.small} onClick={() => go("setup")}>
                    {tr(I18N_KEYS.ALL_CONNECTIONS_AND_LIMITS)}
                  </Button>
                </>
              ) : (
                <>
                  <p className={joinClasses(classes.okLine, classes.statusLabel)}>{tr(I18N_KEYS.ALL_FINE)}</p>
                  <p className={joinClasses(classes.small, classes.muted)}>
                    {items
                      .filter((item) => item.max)
                      .map((item) => `${item.short} ${item.used}${item.unit ?? ""}/${item.max}${item.unit ?? ""}`)
                      .join(" · ")}
                  </p>
                  <Button variant="link" className={classes.small} onClick={() => go("setup")}>
                    {tr(I18N_KEYS.DETAILS_IN_SETTINGS)}
                  </Button>
                </>
              );
            })()
          ) : (
            <StatusMessage tone="loading" />
          )}
        </Surface>
        <Surface>
          <h2>{tr(I18N_KEYS.HER_POSTS)}</h2>
          {latest.size === 0 ? (
            <p className={joinClasses(classes.small, classes.muted)}>{tr(I18N_KEYS.NO_INSIGHTS_YET_READ)}</p>
          ) : (
            <p>
              {tr(I18N_KEYS.REACH_OF_THE_LAST)} {latest.size} {tr(I18N_KEYS.MEASURED_POST_S)} <b>{compact(reach)}</b>.{" "}
              <Button variant="link" onClick={() => go("publish")}>
                {tr(I18N_KEYS.DETAILS)}
              </Button>
            </p>
          )}
        </Surface>
      </div>
      <h2>
        {tr(I18N_KEYS.HOT_TRENDS)} {HOT}
        {tr(I18N_KEYS.USUAL_LAST_2_DAYS)}
      </h2>
      {!hot ? (
        <StatusMessage tone="loading" />
      ) : hot.length === 0 ? (
        <p className={joinClasses(classes.muted, classes.small)}>
          {tr(I18N_KEYS.NONE_RIGHT_NOW)}{" "}
          <Button variant="link" onClick={() => go("trends")}>
            {tr(I18N_KEYS.SEE_ALL_TRENDS)}
          </Button>
        </p>
      ) : (
        <div className={classes.hotRow}>
          {hot.map((post) => (
            <article key={post.id} className={classes.hotCard}>
              <MediaThumbnail items={postPreviews(post.media, post.permalink)} index={0} />
              <Badge tone="hot">{post.boost.toFixed(1)}×</Badge>
              <Button
                type="button"
                variant="link"
                className={classes.small}
                onClick={() => go("trends")}
                title={tr(I18N_KEYS.OPEN_TRENDS_PICK)}
              >
                {post.username
                  ? "@" + post.username
                  : post.sourceId.replace(/^hashtag:/, "#").replace(/^account:/, "@")}{" "}
                · {ago(post.postedAt)}
              </Button>
            </article>
          ))}
        </div>
      )}
    </section>
  );
}
