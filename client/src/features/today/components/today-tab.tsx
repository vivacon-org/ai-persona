import type { RankedPost } from "@/features/trends";
import { I18N_KEYS, locale, tr } from "@/shared/i18n";
import type { MetricsRow, Publication } from "@/features/publishing";
import { MediaThumbnail, LimitRow } from "@/shared/components";
import { postPreviews, ago, compact, limitItems, HOT } from "@/shared/utils";
import "@/features/today/styles/today.scss";
import { PublicationStatus } from "@/shared/enums";
import { useToday } from "../api/use-today";
import type { Tab, TabProps, LimitItem } from "@/shared/types";

/** Home screen: what needs you next, hot trends, quotas and how her last posts did. */
export function TodayTab({ go, status, counts, active, notify }: TabProps) {
  const { data }: ReturnType<typeof useToday> = useToday(active, notify);
  const hot: RankedPost[] | null = data?.trends.filter((post) => post.boost >= HOT).slice(0, 4) ?? null;
  const publications: Publication[] = data?.publications ?? [];
  const metrics: MetricsRow[] = data?.insights ?? [];

  const todo: [number, string, Tab][] = counts
    ? [
        [counts.failed, tr(I18N_KEYS.POST_S_FAILED_CHECK), "publish"],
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
      <header className="bar">
        <h1>{tr(I18N_KEYS.TODAY)}</h1>
        <span className="muted">{tr(I18N_KEYS.WHAT_NEEDS_YOU_NEXT)}</span>
      </header>
      <div className="today">
        <div className="panel">
          <h2>{tr(I18N_KEYS.NEXT_STEPS)}</h2>
          {!counts ? (
            <p className="muted status-label">{tr(I18N_KEYS.LOADING_ELLIPSIS)}</p>
          ) : open.length === 0 ? (
            <p className="muted">
              {tr(I18N_KEYS.NOTHING_WAITING_PICK_TREND)}{" "}
              <button className="link" onClick={() => go("trends")}>
                {tr(I18N_KEYS.OPEN_TRENDS)}
              </button>
            </p>
          ) : (
            <ul className="todo">
              {open.map(([count, text, tab]) => (
                <li key={text}>
                  <button className="link" onClick={() => go(tab)}>
                    <b>{count}</b> {text} →
                  </button>
                </li>
              ))}
            </ul>
          )}
          <p className="small muted">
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
        </div>
        <div className="panel">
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
                  <button className="link small" onClick={() => go("setup")}>
                    {tr(I18N_KEYS.ALL_CONNECTIONS_AND_LIMITS)}
                  </button>
                </>
              ) : (
                <>
                  <p className="ok-line status-label">{tr(I18N_KEYS.ALL_FINE)}</p>
                  <p className="small muted">
                    {items
                      .filter((item) => item.max)
                      .map((item) => `${item.short} ${item.used}${item.unit ?? ""}/${item.max}${item.unit ?? ""}`)
                      .join(" · ")}
                  </p>
                  <button className="link small" onClick={() => go("setup")}>
                    {tr(I18N_KEYS.DETAILS_IN_SETTINGS)}
                  </button>
                </>
              );
            })()
          ) : (
            <p className="muted status-label">{tr(I18N_KEYS.LOADING_ELLIPSIS)}</p>
          )}
        </div>
        <div className="panel">
          <h2>{tr(I18N_KEYS.HER_POSTS)}</h2>
          {latest.size === 0 ? (
            <p className="small muted">{tr(I18N_KEYS.NO_INSIGHTS_YET_READ)}</p>
          ) : (
            <p>
              {tr(I18N_KEYS.REACH_OF_THE_LAST)} {latest.size} {tr(I18N_KEYS.MEASURED_POST_S)} <b>{compact(reach)}</b>.{" "}
              <button className="link" onClick={() => go("publish")}>
                {tr(I18N_KEYS.DETAILS)}
              </button>
            </p>
          )}
        </div>
      </div>
      <h2>
        {tr(I18N_KEYS.HOT_TRENDS)} {HOT}
        {tr(I18N_KEYS.USUAL_LAST_2_DAYS)}
      </h2>
      {!hot ? (
        <p className="muted status-label">{tr(I18N_KEYS.LOADING_ELLIPSIS)}</p>
      ) : hot.length === 0 ? (
        <p className="muted small">
          {tr(I18N_KEYS.NONE_RIGHT_NOW)}{" "}
          <button className="link" onClick={() => go("trends")}>
            {tr(I18N_KEYS.SEE_ALL_TRENDS)}
          </button>
        </p>
      ) : (
        <div className="hot-row">
          {hot.map((post) => (
            <article key={post.id} className="hot-card">
              <MediaThumbnail items={postPreviews(post.media, post.permalink)} index={0} />
              <span className="badge hot">{post.boost.toFixed(1)}×</span>
              <button
                type="button"
                className="small link"
                onClick={() => go("trends")}
                title={tr(I18N_KEYS.OPEN_TRENDS_PICK)}
              >
                {post.username
                  ? "@" + post.username
                  : post.sourceId.replace(/^hashtag:/, "#").replace(/^account:/, "@")}{" "}
                · {ago(post.postedAt)}
              </button>
            </article>
          ))}
        </div>
      )}
    </section>
  );
}
