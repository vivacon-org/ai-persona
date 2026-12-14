import { MediaThumbnail, publicationPreviews } from "@/shared/components/media-popup";
import { compact } from "@/shared/api/api";
import { fullCaption, type MetricsRow, type Publication } from "./api";

/** Published posts with their latest insights, plus the best ones. */
export function Published({ list, fileOf, latest, metrics, busy, onCollect, onDiscard }: {
  list: Publication[]; fileOf: (id: string) => string | undefined; latest: (id: string) => MetricsRow | undefined;
  metrics: MetricsRow[]; busy: string | null; onCollect: () => void; onDiscard: (publication: Publication) => void;
}) {
  const measured = list.map((publication) => ({ publication, metric: latest(publication.id) })).filter((entry) => entry.metric && !entry.metric.error && entry.metric.reach !== null);
  const topPosts = [...measured].sort((first, second) => second.metric!.reach! - first.metric!.reach! || first.publication.id.localeCompare(second.publication.id)).slice(0, 3);
  const avgReach = measured.length ? measured.reduce((sum, entry) => sum + entry.metric!.reach!, 0) / measured.length : 0;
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
            {topPosts.map(({ publication, metric }) => (
              <li key={publication.id}>
                {compact(metric!.reach!)} reach · {new Date(publication.publishedAt!).toLocaleString([], { weekday: "short", hour: "2-digit", minute: "2-digit" })} · {publication.caption.slice(0, 60) || "(no caption)"}
              </li>
            ))}
          </ol>
          {measured.length < 8 && <p className="small muted">Few posts yet: treat this as a hint, not a rule.</p>}
        </div>
      )}
      {list.length === 0 ? <p className="muted">Nothing posted yet.</p> : (
        <div className="list">
          {list.map((publication) => {
            const metric = latest(publication.id);
            const instagramResult = publication.results.find((result) => result.platform === "instagram");
            return (
              <div key={publication.id} className="list-row static">
                <PublicationThumbnails ids={publication.resultIds} fileOf={fileOf} />
                <div className="grow">
                  <div className="small muted">{publication.publishedAt && new Date(publication.publishedAt).toLocaleString()} · {publication.mode === "manual" ? "posted by hand" : "auto"}</div>
                  <pre className="preview small">{fullCaption(publication).slice(0, 300)}</pre>
                  {metric && !metric.error ? (
                    <div className="row small stats">
                      {NUMS.map(([metricKey, label]) => metric[metricKey] !== null && <span key={metricKey}><b>{compact(metric[metricKey]!)}</b> {label}</span>)}
                      <span className="muted">· read {new Date(metric.at).toLocaleString()}</span>
                    </div>
                  ) : metric?.error ? (
                    <div className="small error-text">Insights: {metric.error}</div>
                  ) : publication.platforms.includes("instagram") && !instagramResult?.id && !instagramResult?.permalink ? (
                    <div className="small muted">No insights: the Instagram link was not given when it was marked as posted.</div>
                  ) : null}
                </div>
                <div className="col">
                  {publication.results.map((result) => (
                    <span key={result.platform} className={"badge status-label " + (result.ok ? "published" : "failed")}>
                      {result.permalink ? <a href={result.permalink} target="_blank" rel="noreferrer">{result.platform} ↗</a> : result.platform}
                    </span>
                  ))}
                  <button type="button" className="danger quiet" disabled={!!busy}
                    title="Remove from Published and return images to Studio"
                    onClick={() => onDiscard(publication)}>Discard</button>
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
