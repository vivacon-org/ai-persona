import { MediaThumbnail, postPreviews } from "@/shared/components/media-popup";
import "./today.css";
import { PublicationStatus } from "@/shared/lib/publication-status";
import { useEffect, useState } from "react";
import { ago, api, compact } from "@/shared/api/api";
import type { MetricsRow, Publication } from "@/features/publishing";
import type { RankedPost } from "@/features/trends";
import type { Tab, TabProps } from "@/shared/types/tab";
import { LimitRow, limitItems } from "@/shared/components/limits";
import { HOT } from "@/shared/lib/constants";

/** Home screen: what needs you next, hot trends, quotas and how her last posts did. */
export function TodayTab({ go, status, counts, active, notify }: TabProps) {
  const [hot, setHot] = useState<RankedPost[] | null>(null);
  const [publications, setPublications] = useState<Publication[]>([]);
  const [metrics, setMetrics] = useState<MetricsRow[]>([]);
  useEffect(() => {
    if (!active) return;
    api<{ trends: RankedPost[]; publications: Publication[]; insights: MetricsRow[] }>("/api/today")
      .then((data) => {
        setHot(data.trends.filter((post) => post.boost >= HOT).slice(0, 4));
        setPublications(data.publications);
        setMetrics(data.insights);
      })
      .catch((error) => notify(error.message, "error"));
  }, [active]);

  const todo: [number, string, Tab][] = counts ? [
    [counts.failed, "post(s) failed: check and retry", "publish"],
    [counts.toReview, "Flow image(s) to review", "candidates"],
    [counts.ready, "good image(s) not in a post yet", "candidates"],
    [counts.drafts, "draft post(s) to finish", "publish"],
    [counts.needPrompt, "post idea(s) need a prompt", "candidates"],
    [counts.needImages, "prompt(s) waiting for Flow images", "candidates"],
  ] : [];
  const open = todo.filter(([count]) => count > 0);
  const week = Date.now() - 7 * 86_400_000;
  const postedThisWeek = publications.filter((publication) => publication.status === PublicationStatus.PUBLISHED && (publication.publishedAt ?? 0) >= week).length;
  const next = publications
    .filter((publication) => publication.status === PublicationStatus.SCHEDULED && publication.scheduledAt)
    .sort((first, second) => first.scheduledAt! - second.scheduledAt! || first.id.localeCompare(second.id))[0];
  const latest = new Map<string, MetricsRow>();
  for (const row of metrics) if (!row.error) latest.set(row.publicationId, row);
  const reach = [...latest.values()].reduce((sum, row) => sum + (row.reach ?? 0), 0);

  return (
    <section>
      <header className="bar">
        <h1>Today</h1>
        <span className="muted">What needs you next.</span>
      </header>
      <div className="today">
        <div className="panel">
          <h2>Next steps</h2>
          {!counts ? <p className="muted status-label">Loading…</p> : open.length === 0 ? (
            <p className="muted">Nothing waiting. Pick a trend to start a new post. <button className="link" onClick={() => go("trends")}>Open Trends</button></p>
          ) : (
            <ul className="todo">
              {open.map(([count, text, tab]) => (
                <li key={text}><button className="link" onClick={() => go(tab)}><b>{count}</b> {text} →</button></li>
              ))}
            </ul>
          )}
          <p className="small muted">
            Posted this week: {postedThisWeek}.{" "}
            {next ? <>Next scheduled: {new Date(next.scheduledAt!).toLocaleString()}.</> : counts?.scheduled === 0 ? "Nothing scheduled." : ""}
          </p>
        </div>
        <div className="panel">
          <h2>Limits</h2>
          {status ? (() => {
            const items = limitItems(status);
            const alerts = items.filter((item) => item.level !== "ok");
            return alerts.length ? (
              <>
                {alerts.map((item) => <LimitRow key={item.name} item={item} />)}
                <button className="link small" onClick={() => go("setup")}>All connections and limits →</button>
              </>
            ) : (
              <>
                <p className="ok-line status-label">✓ All fine</p>
                <p className="small muted">{items.filter((item) => item.max).map((item) => `${item.short} ${item.used}${item.unit ?? ""}/${item.max}${item.unit ?? ""}`).join(" · ")}</p>
                <button className="link small" onClick={() => go("setup")}>Details in Settings →</button>
              </>
            );
          })() : <p className="muted status-label">Loading…</p>}
        </div>
        <div className="panel">
          <h2>Her posts</h2>
          {latest.size === 0 ? (
            <p className="small muted">No insights yet. They are read 1 h, 1 day, 3 days and 7 days after a post (needs the Instagram link when you post by hand).</p>
          ) : (
            <p>Reach of the last {latest.size} measured post(s): <b>{compact(reach)}</b>. <button className="link" onClick={() => go("publish")}>Details →</button></p>
          )}
        </div>
      </div>
      <h2>🔥 Hot trends (≥ {HOT}× usual, last 2 days)</h2>
      {!hot ? <p className="muted status-label">Loading…</p> : hot.length === 0 ? (
        <p className="muted small">None right now. <button className="link" onClick={() => go("trends")}>See all trends</button></p>
      ) : (
        <div className="hot-row">
          {hot.map((post) => (
            <article key={post.id} className="hot-card">
              <MediaThumbnail items={postPreviews(post.media, post.permalink)} index={0} />
              <span className="badge hot">{post.boost.toFixed(1)}×</span>
              <button type="button" className="small link" onClick={() => go("trends")} title="Open Trends to pick it">
                {post.username ? "@" + post.username : post.sourceId.replace(/^hashtag:/, "#").replace(/^account:/, "@")} · {ago(post.postedAt)}
              </button>
            </article>
          ))}
        </div>
      )}
    </section>
  );
}
