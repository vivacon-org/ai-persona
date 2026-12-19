import { lazy, Suspense, useState, type LazyExoticComponent } from "react";
import { Card, Icon, NativeSelect, StatusMessage } from "@/shared/components";
import { I18N_KEYS, locale, tr, type TranslationKey } from "@/shared/i18n";
import type { State } from "@/shared/types";
import styles from "../styles/analytics.module.scss";
import type { Metric, MetricReading, Post, Reading } from "../types";

const PostChart: LazyExoticComponent<typeof import("./post-chart").default> = lazy(() => import("./post-chart"));

const metrics: readonly (readonly [Metric, TranslationKey])[] = [
  ["views", I18N_KEYS.VIEWS],
  ["likes", I18N_KEYS.DASHBOARD_LIKES],
  ["reactions", I18N_KEYS.DASHBOARD_REACTIONS],
  ["comments", I18N_KEYS.DASHBOARD_COMMENTS],
  ["shares", I18N_KEYS.SHARES],
  ["reach", I18N_KEYS.REACH],
  ["saved", I18N_KEYS.DASHBOARD_SAVES],
];

export function AnalyticsPost({ post, details }: { post: Post; details: boolean }) {
  const [selected, setSelected]: State<Metric | null> = useState<Metric | null>(null);
  const title: string = post.title.trim() || tr(I18N_KEYS.DASHBOARD_UNTITLED);

  if (!details) {
    const Cover: "a" | "div" = post.url ? "a" : "div";
    return (
      <Card className={styles.overviewPost} aria-label={title}>
        <Cover
          className={styles.cover}
          {...(post.url ? { href: post.url, target: "_blank", rel: "noreferrer", "aria-label": title } : {})}
        >
          <span className={styles.coverFallback} aria-hidden="true">
            {title}
          </span>
          <Thumbnail url={post.thumbnail} />
        </Cover>
        <div className={styles.coverMetrics}>
          {metrics.map(([metric, label]) => {
            const value: number | undefined = post.counts[metric];
            if (value === undefined) return null;
            const count: string = value.toLocaleString(locale());
            const description: string = `${tr(label)} ${count}`;
            return (
              <span key={metric} className={styles.coverMetric} role="img" aria-label={description} title={description}>
                <Icon name={`metric-${metric}`} size={15} />
                {count}
              </span>
            );
          })}
        </div>
      </Card>
    );
  }

  const options: { value: Metric; label: string }[] = metrics
    .filter(([key]) => post.history.some(({ counts }) => counts[key] !== undefined))
    .map(([value, label]) => ({ value, label: tr(label) }));
  const current: { value: Metric; label: string } | undefined =
    options.find(({ value }) => value === selected) ?? options[0];
  const readings: MetricReading[] = current
    ? post.history.flatMap(({ at, counts }: Reading) => {
        const value: number | undefined = counts[current.value];
        return value === undefined ? [] : [{ at, value }];
      })
    : [];
  return (
    <Card className={styles.post}>
      <header className={styles.postHeading}>
        <Thumbnail url={post.thumbnail} />
        <div className={styles.postDetails}>
          <h2 title={title}>{title}</h2>
          {post.publishedAt !== null && (
            <time dateTime={new Date(post.publishedAt).toISOString()}>
              {new Date(post.publishedAt).toLocaleDateString(locale(), { dateStyle: "medium" })}
            </time>
          )}
          {post.url && (
            <a href={post.url} target="_blank" rel="noreferrer">
              {tr(I18N_KEYS.OPEN_POST)}
            </a>
          )}
        </div>
      </header>
      {current && readings.length ? (
        <>
          <div className={styles.chartHeading}>
            <strong>{readings.at(-1)?.value.toLocaleString(locale())}</strong>
            <NativeSelect<Metric>
              aria-label={tr(I18N_KEYS.DASHBOARD_METRIC)}
              options={options}
              value={current.value}
              onChange={setSelected}
            />
          </div>
          <Suspense fallback={<StatusMessage tone="loading" />}>
            <PostChart readings={readings} publishedAt={post.publishedAt} label={current.label} />
          </Suspense>
        </>
      ) : (
        <StatusMessage>{tr(I18N_KEYS.DASHBOARD_NO_METRICS)}</StatusMessage>
      )}
    </Card>
  );
}

function Thumbnail({ url }: { url: string | null }) {
  return (
    url && (
      <img
        key={url}
        src={url}
        alt=""
        loading="lazy"
        decoding="async"
        referrerPolicy="no-referrer"
        onError={(event) => {
          event.currentTarget.hidden = true;
        }}
      />
    )
  );
}
