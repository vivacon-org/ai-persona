import { PublicationStatus } from "../../domain/model";
import { useEffect, useState } from "react";
import { ago, api, compact, type MetricsRow, type Publication, type RankedPost } from "../api";
import { MediaThumbnail, postPreviews } from "../media-popup";
import type { Tab, TabProps } from "../App";
import { LimitRow } from "../limits";
import { limitItems } from "../limits";

/** Boost from which a post counts as a hot trend (5× its source's usual growth). */
export const HOT = 5;

/** Home screen: what needs you next, hot trends, quotas and how her last posts did. */
export function TodayTab({ go, status, counts, active, notify }: TabProps) {
  const [hot, setHot] = useState<RankedPost[] | null>(null);
  const [pubs, setPubs] = useState<Publication[]>([]);
  const [metrics, setMetrics] = useState<MetricsRow[]>([]);
  useEffect(() => {
    if (!active) return;
    api<{ trends: RankedPost[]; publications: Publication[]; insights: MetricsRow[] }>("/api/today")
      .then((d) => {
        setHot(d.trends.filter((x) => x.boost >= HOT).slice(0, 4));
        setPubs(d.publications);
        setMetrics(d.insights);
      })
      .catch((e) => notify(e.message, "error"));
  }, [active]);

  const todo: [number, string, Tab][] = counts ? [
    [counts.failed, "post(s) failed: check and retry", "publish"],
    [counts.toReview, "Flow image(s) to review", "candidates"],
    [counts.ready, "good image(s) not in a post yet", "candidates"],
    [counts.drafts, "draft post(s) to finish", "publish"],
    [counts.needPrompt, "post idea(s) need a prompt", "candidates"],
    [counts.needImages, "prompt(s) waiting for Flow images", "candidates"],
  ] : [];
  const open = todo.filter(([n]) => n > 0);
  const week = Date.now() - 7 * 86_400_000;
  const postedThisWeek = pubs.filter((p) => p.status === PublicationStatus.PUBLISHED && (p.publishedAt ?? 0) >= week).length;
  const next = pubs.filter((p) => p.status === PublicationStatus.SCHEDULED && p.scheduledAt).sort((a, b) => a.scheduledAt! - b.scheduledAt! || a.id.localeCompare(b.id))[0];
  const latest = new Map<string, MetricsRow>();
  for (const m of metrics) if (!m.error) latest.set(m.publicationId, m);
  const reach = [...latest.values()].reduce((s, m) => s + (m.reach ?? 0), 0);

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
              {open.map(([n, text, tab]) => (
                <li key={text}><button className="link" onClick={() => go(tab)}><b>{n}</b> {text} →</button></li>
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
            const alerts = items.filter((x) => x.level !== "ok");
            return alerts.length ? (
              <>
                {alerts.map((x) => <LimitRow key={x.name} item={x} />)}
                <button className="link small" onClick={() => go("setup")}>All connections and limits →</button>
              </>
            ) : (
              <>
                <p className="ok-line status-label">✓ All fine</p>
                <p className="small muted">{items.filter((x) => x.max).map((x) => `${x.short} ${x.used}${x.unit ?? ""}/${x.max}${x.unit ?? ""}`).join(" · ")}</p>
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
          {hot.map((p) => (
            <article key={p.id} className="hot-card">
              <MediaThumbnail items={postPreviews(p.media, p.permalink)} index={0} />
              <span className="badge hot">{p.boost.toFixed(1)}×</span>
              <button type="button" className="small link" onClick={() => go("trends")} title="Open Trends to pick it">
                {p.username ? "@" + p.username : p.sourceId.replace(/^hashtag:/, "#").replace(/^account:/, "@")} · {ago(p.postedAt)}
              </button>
            </article>
          ))}
        </div>
      )}
    </section>
  );
}

