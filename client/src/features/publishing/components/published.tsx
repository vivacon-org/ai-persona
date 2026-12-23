import type { ReactNode, JSX } from "react";
import classes from "@/features/publishing/styles/classes";
import { joinClasses } from "@/shared/styles/join-classes";
import { type TranslationKey, I18N_KEYS, locale, tr } from "@/shared/i18n";
import { InfiniteList, Badge, Card, MediaPoster, MediaThumbnail, Surface, Button } from "@/shared/components";
import { publicationPreviews, compact } from "@/shared/utils";
import { fullCaption } from "@/features/publishing/utils/full-caption";
import { type MetricsRow, type Publication } from "@/features/publishing/types";

/** Published posts with their latest insights, plus the best ones. */
export function Published({
  active,
  list,
  fileOf,
  latest,
  nameOf,
  metrics,
  busy,
  onCollect,
  onDiscard,
  socialAccounts,
}: {
  active: boolean;
  list: Publication[];
  fileOf: (id: string) => string | undefined;
  latest: (id: string) => MetricsRow | undefined;
  /** A network's name. */
  nameOf: (platform: string) => string;
  metrics: MetricsRow[];
  busy: string | null;
  onCollect: () => void;
  onDiscard: (publication: Publication) => void;
  socialAccounts?: ReactNode;
}): JSX.Element {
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
      {list.length > 0 && (
        <div className={classes.row} style={{ marginBottom: 14 }}>
          <span className={joinClasses(classes.small, classes.muted, classes.grow)}>
            {tr(I18N_KEYS.INSIGHTS_READ_1_H)}
            {metrics.length} {tr(I18N_KEYS.READINGS_SO_FAR)}
          </span>
          <Button disabled={!!busy} title={tr(I18N_KEYS.READS_POSTS_DUE_NOW)} onClick={onCollect}>
            {busy === "collect" ? "Reading…" : tr(I18N_KEYS.READ_INSIGHTS_NOW)}
          </Button>
        </div>
      )}
      {measured.length >= 2 && (
        <Surface>
          <h2>{tr(I18N_KEYS.WHAT_WORKED)}</h2>
          <p className={classes.small}>
            {tr(I18N_KEYS.AVERAGE_REACH)} <b>{compact(Math.round(avgReach))}</b> {tr(I18N_KEYS.OVER)} {measured.length}{" "}
            {tr(I18N_KEYS.POSTS_BEST_POSTS)}
          </p>
          <ol className={classes.small}>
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
          {measured.length < 8 && (
            <p className={joinClasses(classes.small, classes.muted)}>{tr(I18N_KEYS.FEW_POSTS_YET_TREAT)}</p>
          )}
        </Surface>
      )}
      {list.length === 0 ? (
        !socialAccounts && <p className={classes.muted}>{tr(I18N_KEYS.NOTHING_POSTED_YET)}</p>
      ) : (
        <InfiniteList items={list} active={active}>
          {(publication) => {
            const caption: string = fullCaption(publication);
            const metric: MetricsRow | undefined = latest(publication.id);
            // Without the id or link of the post on the network, its numbers cannot be read.
            const unlinked: boolean = !publication.results.some((result) => result.id || result.permalink);
            const preview: ReturnType<typeof publicationPreviews>[number] | undefined = publicationPreviews(
              publication.resultIds,
              fileOf,
            )[0];
            return (
              <Card key={publication.id} className={classes.tallCard}>
                <div className={classes.media} aria-hidden="true">
                  {preview ? (
                    <MediaPoster item={preview} />
                  ) : (
                    <span className={classes.expired}>{tr(I18N_KEYS.NO_PREVIEW)}</span>
                  )}
                </div>
                <div className={classes.cardBody}>
                  <div className={classes.cardInfo}>
                    <div className={classes.row}>
                      {publication.results.map((result) => (
                        <Badge key={result.platform} tone={result.ok ? "published" : "failed"} status>
                          {result.permalink ? (
                            <a href={result.permalink} target="_blank" rel="noreferrer">
                              {nameOf(result.platform)} ↗
                            </a>
                          ) : (
                            nameOf(result.platform)
                          )}
                        </Badge>
                      ))}
                    </div>
                    <div className={joinClasses(classes.small, classes.muted)}>
                      {publication.publishedAt && new Date(publication.publishedAt).toLocaleString(locale())} ·{" "}
                      {publication.mode === "manual" ? tr(I18N_KEYS.POSTED_BY_HAND) : tr(I18N_KEYS.AUTO)}
                    </div>
                    <div className={classes.caption} title={caption}>
                      {caption}
                    </div>
                    {metric && !metric.error ? (
                      <div className={joinClasses(classes.row, classes.small, classes.stats)}>
                        {NUMS.map(
                          ([metricKey, label]) =>
                            metric[metricKey] !== null && (
                              <span key={metricKey}>
                                <b>{compact(metric[metricKey]!)}</b> {tr(label)}
                              </span>
                            ),
                        )}
                      </div>
                    ) : metric?.error ? (
                      <div className={joinClasses(classes.small, classes.errorText)}>
                        {tr(I18N_KEYS.INSIGHTS)} {metric.error}
                      </div>
                    ) : unlinked ? (
                      <div className={joinClasses(classes.small, classes.muted)}>
                        {tr(I18N_KEYS.NO_INSIGHTS_POST_S)}
                      </div>
                    ) : null}
                  </div>
                  <div className={classes.row}>
                    <div className={classes.grow} />
                    <Button
                      type="button"
                      variant="danger"
                      disabled={!!busy}
                      title={tr(I18N_KEYS.REMOVE_PUBLISHED_RETURN_IMAGES)}
                      onClick={() => onDiscard(publication)}
                    >
                      {tr(I18N_KEYS.DISCARD)}
                    </Button>
                  </div>
                </div>
              </Card>
            );
          }}
        </InfiniteList>
      )}
      {socialAccounts}
    </>
  );
}

export function PublicationThumbnails({
  ids,
  fileOf,
}: {
  ids: string[];
  fileOf: (id: string) => string | undefined;
}): JSX.Element {
  const media: {
    type: "IMAGE" | "VIDEO";
    url: string | null;
    thumbnailUrl: string | null;
    label: string;
    originalUrl?: string;
    id: string;
  }[] = publicationPreviews(ids, fileOf);
  return (
    <div className={classes.mini}>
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
