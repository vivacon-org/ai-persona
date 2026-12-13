import { compact, fullCaption, type MetricsRow, type Publication } from "../../api";
import { MediaThumbnail, publicationPreviews } from "../../media-popup";

/** Published posts with their latest insights, plus the best ones. */
export function Published({ list, fileOf, latest, metrics, busy, onCollect, onDiscard }: {
  list: Publication[]; fileOf: (id: string) => string | undefined; latest: (id: string) => MetricsRow | undefined;
  metrics: MetricsRow[]; busy: string | null; onCollect: () => void; onDiscard: (p: Publication) => void;
}) {
  const measured = list.map((p) => ({ p, m: latest(p.id) })).filter((x) => x.m && !x.m.error && x.m.reach !== null);
  const top = [...measured].sort((a, b) => b.m!.reach! - a.m!.reach! || a.p.id.localeCompare(b.p.id)).slice(0, 3);
  const avgReach = measured.length ? measured.reduce((s, x) => s + x.m!.reach!, 0) / measured.length : 0;
  return (
    <>
      <div className="row">
        <span className="small muted grow">Insights are read 1 h, 1 day, 3 days and 7 days after posting ({metrics.length} readings so far).</span>
        <button disabled={!!busy} title="Reads posts that are due now (a few Meta calls)" onClick={onCollect}>{busy === "collect" ? "Reading…" : "Read insights now"}</button>
      </div>
      {measured.length >= 2 && (
        <div className="panel">
          <h2>What worked</h2>
          <p className="small">Average reach: <b>{compact(Math.round(avgReach))}</b> over {measured.length} posts. Best posts:</p>
          <ol className="small">
            {top.map(({ p, m }) => (
              <li key={p.id}>
                {compact(m!.reach!)} reach · {new Date(p.publishedAt!).toLocaleString([], { weekday: "short", hour: "2-digit", minute: "2-digit" })} · {p.caption.slice(0, 60) || "(no caption)"}
              </li>
            ))}
          </ol>
          {measured.length < 8 && <p className="small muted">Few posts yet: treat this as a hint, not a rule.</p>}
        </div>
      )}
      {list.length === 0 ? <p className="muted">Nothing posted yet.</p> : (
        <div className="list">
          {list.map((p) => {
            const m = latest(p.id);
            const ig = p.results.find((r) => r.platform === "instagram");
            return (
              <div key={p.id} className="list-row static">
                <PublicationThumbnails ids={p.resultIds} fileOf={fileOf} />
                <div className="grow">
                  <div className="small muted">{p.publishedAt && new Date(p.publishedAt).toLocaleString()} · {p.mode === "manual" ? "posted by hand" : "auto"}</div>
                  <pre className="preview small">{fullCaption(p).slice(0, 300)}</pre>
                  {m && !m.error ? (
                    <div className="row small stats">
                      {NUMS.map(([k, label]) => m[k] !== null && <span key={k}><b>{compact(m[k]!)}</b> {label}</span>)}
                      <span className="muted">· read {new Date(m.at).toLocaleString()}</span>
                    </div>
                  ) : m?.error ? (
                    <div className="small error-text">Insights: {m.error}</div>
                  ) : p.platforms.includes("instagram") && !ig?.id && !ig?.permalink ? (
                    <div className="small muted">No insights: the Instagram link was not given when it was marked as posted.</div>
                  ) : null}
                </div>
                <div className="col">
                  {p.results.map((r) => (
                    <span key={r.platform} className={"badge status-label " + (r.ok ? "published" : "failed")}>
                      {r.permalink ? <a href={r.permalink} target="_blank" rel="noreferrer">{r.platform} ↗</a> : r.platform}
                    </span>
                  ))}
                  <button type="button" className="danger quiet" disabled={!!busy}
                    title="Remove from Published and return images to Studio"
                    onClick={() => onDiscard(p)}>Discard</button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </>
  );
}

export function PublicationThumbnails({ ids, fileOf }: { ids: string[]; fileOf: (id: string) => string | undefined }) {
  const media = publicationPreviews(ids, fileOf);
  return <div className="mini">{media.slice(0, 4).map(({ id }, index) => <MediaThumbnail key={id} items={media} index={index} />)}</div>;
}

export const NUMS = [["reach", "Reach"], ["likes", "♥"], ["comments", "💬"], ["saved", "Saved"], ["shares", "Shares"], ["views", "Views"]] as const;
