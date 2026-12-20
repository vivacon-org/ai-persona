import { lazy, Suspense, useState, type LazyExoticComponent } from "react";
import { Card, Icon, NativeSelect, StatusMessage } from "@/shared/components";
import { I18N_KEYS, locale, tr, type TranslationKey } from "@/shared/i18n";
import type { State } from "@/shared/types";
import styles from "@/features/analytics/styles/analytics.module.scss";
import type { Metric, MetricReading, Post } from "@/features/analytics/types";

const PostChart: LazyExoticComponent<typeof import("./post-chart").default> = lazy(() => import("./post-chart"));

const metrics: readonly (readonly [Metric, TranslationKey])[] = [
  ["views", I18N_KEYS.VIEWS],
  ["likes", I18N_KEYS.DASHBOARD_LIKES],
  ["comments", I18N_KEYS.DASHBOARD_COMMENTS],
  ["shares", I18N_KEYS.SHARES],
  ["reactions", I18N_KEYS.DASHBOARD_REACTIONS],
  ["reach", I18N_KEYS.REACH],
  ["saved", I18N_KEYS.DASHBOARD_SAVES],
];

export function AnalyticsPost({ post, details }: { post: Post; details: boolean }) {
  const [selected, setSelected]: State<string | null> = useState<string | null>(null);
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
            const value: number | null | undefined = post.counts[metric];
            if (value == null && (metric === "saved" || metric === "reach" || metric === "reactions")) return null;
            const count: string = value?.toLocaleString(locale()) ?? "\u2014";
            const description: string = `${tr(label)} ${count}`;
            return (
              <span
                key={metric}
                data-metric={metric}
                className={styles.coverMetric}
                role="img"
                aria-label={description}
                title={description}
              >
                <Icon name={`metric-${metric}`} size={15} />
                {count}
              </span>
            );
          })}
        </div>
      </Card>
    );
  }

  type Series = { value: string; label: string; metric: Metric; daily: boolean };
  const options: Series[] = [];
  for (const [metric, label] of metrics) {
    if (post.daily?.some((row) => row.counts[metric] != null)) {
      options.push({
        value: metric + "-daily",
        label: tr(label) + " (" + tr(I18N_KEYS.DAILY_PT) + ")",
        metric,
        daily: true,
      });
    }
    if (post.history.some((row) => row.counts[metric] != null)) {
      options.push({ value: metric, label: tr(label), metric, daily: false });
    }
  }
  const current: Series | undefined = options.find((option) => option.value === selected) ?? options[0];
  const readings: MetricReading[] = [];
  if (current) {
    for (const row of current.daily ? (post.daily ?? []) : post.history) {
      const value: number | null | undefined = row.counts[current.metric];
      if (value != null) readings.push({ at: "date" in row ? Date.parse(row.date) : row.at, value });
    }
  }
  const last: MetricReading | undefined = readings.at(-1);
  return (
    <Card className={styles.post} data-metric={current?.metric}>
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
      {current && last ? (
        <>
          <div className={styles.chartHeading}>
            <strong>
              {last.value.toLocaleString(locale())}
              {current.daily && (
                <small>
                  {" "}
                  {new Date(last.at).toLocaleDateString(locale(), { timeZone: "UTC", month: "short", day: "numeric" })}
                </small>
              )}
            </strong>
            <NativeSelect<string>
              aria-label={tr(I18N_KEYS.DASHBOARD_METRIC)}
              options={options}
              value={current.value}
              onChange={setSelected}
            />
          </div>
          <Suspense fallback={<StatusMessage tone="loading" />}>
            <PostChart daily={current.daily} readings={readings} publishedAt={post.publishedAt} label={current.label} />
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
