import { type TranslationKey, I18N_KEYS, locale, tr } from "@/shared/i18n";
import { MediaThumbnail } from "@/shared/components";
import { publicationPreviews, compact } from "@/shared/utils";
import { fullCaption } from "../utils/full-caption";
import { type MetricsRow, type Publication, type PlatformResult } from "../types";

/** Published posts with their latest insights, plus the best ones. */
export function Published({
  list,
  fileOf,
  latest,
  metrics,
  busy,
  onCollect,
  onDiscard,
}: {
  list: Publication[];
  fileOf: (id: string) => string | undefined;
  latest: (id: string) => MetricsRow | undefined;
  metrics: MetricsRow[];
  busy: string | null;
  onCollect: () => void;
  onDiscard: (publication: Publication) => void;
}) {
  const measured: { publication: Publication; metric: MetricsRow | undefined }[] = list
    .map((publication) => ({ publication, metric: latest(publication.id) }))
    .filter((entry) => entry.metric && !entry.metric.error && entry.metric.reach !== null);
  const topPosts: { publication: Publication; metric: MetricsRow | undefined }[] = [...measured]
    .sort(
      (first, second) =>
        second.metric!.reach! - first.metric!.reach! || first.publication.id.localeCompare(second.publication.id),
    )
    .slice(0, 3);
  const avgReach: number = measured.length
    ? measured.reduce((sum, entry) => sum + entry.metric!.reach!, 0) / measured.length
    : 0;
  return (
    <>
      <div className="row">
        <span className="small muted grow">
          {tr(I18N_KEYS.INSIGHTS_READ_1_H)}
          {metrics.length} {tr(I18N_KEYS.READINGS_SO_FAR)}
        </span>
        <button disabled={!!busy} title={tr(I18N_KEYS.READS_POSTS_DUE_NOW)} onClick={onCollect}>
          {busy === "collect" ? "Reading…" : tr(I18N_KEYS.READ_INSIGHTS_NOW)}
        </button>
      </div>
      {measured.length >= 2 && (
        <div className="panel">
          <h2>{tr(I18N_KEYS.WHAT_WORKED)}</h2>
          <p className="small">
            {tr(I18N_KEYS.AVERAGE_REACH)} <b>{compact(Math.round(avgReach))}</b> {tr(I18N_KEYS.OVER)} {measured.length}{" "}
            {tr(I18N_KEYS.POSTS_BEST_POSTS)}
          </p>
          <ol className="small">
            {topPosts.map(({ publication, metric }) => (
              <li key={publication.id}>
                {compact(metric!.reach!)} {tr(I18N_KEYS.REACH_WITH_SEPARATOR)}{" "}
                {new Date(publication.publishedAt!).toLocaleString(locale(), {
                  weekday: "short",
                  hour: "2-digit",
                  minute: "2-digit",
                })}{" "}
                · {publication.caption.slice(0, 60) || tr(I18N_KEYS.NO_CAPTION)}
              </li>
            ))}
          </ol>
          {measured.length < 8 && <p className="small muted">{tr(I18N_KEYS.FEW_POSTS_YET_TREAT)}</p>}
        </div>
      )}
      {list.length === 0 ? (
        <p className="muted">{tr(I18N_KEYS.NOTHING_POSTED_YET)}</p>
      ) : (
        <div className="list">
          {list.map((publication) => {
            const metric: MetricsRow | undefined = latest(publication.id);
            const instagramResult: PlatformResult | undefined = publication.results.find(
              (result) => result.platform === "instagram",
            );
            return (
              <div key={publication.id} className="list-row static">
                <PublicationThumbnails ids={publication.resultIds} fileOf={fileOf} />
                <div className="grow">
                  <div className="small muted">
                    {publication.publishedAt && new Date(publication.publishedAt).toLocaleString(locale())} ·{" "}
                    {publication.mode === "manual" ? tr(I18N_KEYS.POSTED_BY_HAND) : tr(I18N_KEYS.AUTO)}
                  </div>
                  <pre className="preview small">{fullCaption(publication).slice(0, 300)}</pre>
                  {metric && !metric.error ? (
                    <div className="row small stats">
                      {NUMS.map(
                        ([metricKey, label]) =>
                          metric[metricKey] !== null && (
                            <span key={metricKey}>
                              <b>{compact(metric[metricKey]!)}</b> {tr(label)}
                            </span>
                          ),
                      )}
                      <span className="muted">
                        {tr(I18N_KEYS.READ)} {new Date(metric.at).toLocaleString(locale())}
                      </span>
                    </div>
                  ) : metric?.error ? (
                    <div className="small error-text">
                      {tr(I18N_KEYS.INSIGHTS)} {metric.error}
                    </div>
                  ) : publication.platforms.includes("instagram") &&
                    !instagramResult?.id &&
                    !instagramResult?.permalink ? (
                    <div className="small muted">{tr(I18N_KEYS.NO_INSIGHTS_INSTAGRAM_LINK)}</div>
                  ) : null}
                </div>
                <div className="col">
                  {publication.results.map((result) => (
                    <span
                      key={result.platform}
                      className={"badge status-label " + (result.ok ? "published" : "failed")}
                    >
                      {result.permalink ? (
                        <a href={result.permalink} target="_blank" rel="noreferrer">
                          {result.platform} ↗
                        </a>
                      ) : (
                        result.platform
                      )}
                    </span>
                  ))}
                  <button
                    type="button"
                    className="danger quiet"
                    disabled={!!busy}
                    title={tr(I18N_KEYS.REMOVE_PUBLISHED_RETURN_IMAGES)}
                    onClick={() => onDiscard(publication)}
                  >
                    {tr(I18N_KEYS.DISCARD)}
                  </button>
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
  const media: {
    type: "IMAGE" | "VIDEO";
    url: string | null;
    thumbnailUrl: string | null;
    label: string;
    originalUrl?: string;
    id: string;
  }[] = publicationPreviews(ids, fileOf);
  return (
    <div className="mini">
      {media.slice(0, 4).map(({ id }, index) => (
        <MediaThumbnail key={id} items={media} index={index} />
      ))}
    </div>
  );
}

export const NUMS: readonly (readonly [
  "reach" | "likes" | "comments" | "saved" | "shares" | "views",
  TranslationKey,
])[] = [
  ["reach", I18N_KEYS.REACH],
  ["likes", I18N_KEYS.LIKES_ICON],
  ["comments", I18N_KEYS.COMMENTS_ICON],
  ["saved", I18N_KEYS.SAVED],
  ["shares", I18N_KEYS.SHARES],
  ["views", I18N_KEYS.VIEWS],
] as const;
