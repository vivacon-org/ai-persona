import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { api } from "@/shared/api";
import { Button, LinkButton, PageHeader, ProgressBar, StatusMessage } from "@/shared/components";
import { useApiView } from "@/shared/hooks";
import { I18N_KEYS, tr, translateExternalText, type TranslationKey } from "@/shared/i18n";
import type { State, TabProps } from "@/shared/types";
import sharedClasses from "@/shared/styles/classes";
import { joinClasses } from "@/shared/styles/join-classes";
import { AnalyticsPost } from "./analytics-post";
import styles from "@/features/analytics/styles/analytics.module.scss";
import type { AnalyticsPage, Platform } from "@/features/analytics/types";

const ANALYTICS_URL: string = "/api/analytics/";
const platforms: readonly (readonly [Platform, TranslationKey])[] = [
  ["instagram", I18N_KEYS.INSTAGRAM],
  ["facebook", I18N_KEYS.FACEBOOK],
  ["youtube", I18N_KEYS.YOUTUBE],
  ["tiktok", I18N_KEYS.TIKTOK],
];

export function AnalyticsTab({
  active,
  notify,
  status,
  go,
  embedded = false,
}: Pick<TabProps, "active" | "notify"> & {
  status?: TabProps["status"] | undefined;
  go?: TabProps["go"] | undefined;
  embedded?: boolean;
}) {
  const [selected, setSelected]: State<Platform> = useState<Platform>("instagram");
  const [details, setDetails]: State<boolean> = useState(false);
  const [refreshTicks, setRefreshTicks]: State<Partial<Record<Platform, number>>> = useState({});
  const [isRefreshing, setIsRefreshing]: State<boolean> = useState(false);

  function moveTab(event: KeyboardEvent<HTMLButtonElement>, index: number): void {
    const last: number = platforms.length - 1;
    const movement: Record<string, number> = {
      ArrowLeft: index === 0 ? last : index - 1,
      ArrowRight: index === last ? 0 : index + 1,
      Home: 0,
      End: last,
    };
    const next: number | undefined = movement[event.key];
    const platform: Platform | undefined = next === undefined ? undefined : platforms[next]?.[0];
    if (!platform) return;
    event.preventDefault();
    setSelected(platform);
    document.getElementById(`analytics-tab-${platform}`)?.focus();
  }

  const detailsSwitch: React.JSX.Element = (
    <Button
      className={styles.feedSwitch}
      role="switch"
      aria-checked={details}
      onClick={() => setDetails((current) => !current)}
    >
      {tr(I18N_KEYS.DASHBOARD_DETAILS)}
      <span className={styles.switchTrack} aria-hidden="true" />
    </Button>
  );

  const platformTabs: React.JSX.Element = (
    <div
      className={joinClasses(styles.tabs, embedded && styles.embeddedTabs)}
      role="tablist"
      aria-label={tr(I18N_KEYS.SOCIAL_ACCOUNTS)}
    >
      {platforms.map(([platform, label], index) => (
        <Button
          key={platform}
          id={`analytics-tab-${platform}`}
          role="tab"
          aria-selected={selected === platform}
          aria-controls={`analytics-panel-${platform}`}
          tabIndex={selected === platform ? 0 : -1}
          onClick={() => setSelected(platform)}
          onKeyDown={(event) => moveTab(event, index)}
        >
          {tr(label)}
        </Button>
      ))}
    </div>
  );

  return (
    <section>
      {embedded ? (
        <div className={styles.embeddedToolbar}>
          {platformTabs}
          <div className={styles.controls}>
            {detailsSwitch}
            <Button
              disabled={isRefreshing}
              onClick={() => setRefreshTicks((ticks) => ({ ...ticks, [selected]: (ticks[selected] ?? 0) + 1 }))}
            >
              {tr(isRefreshing ? I18N_KEYS.REFRESHING : I18N_KEYS.REFRESH)}
            </Button>
          </div>
        </div>
      ) : (
        <>
          <PageHeader title={tr(I18N_KEYS.DASHBOARD)}>{detailsSwitch}</PageHeader>
          {platformTabs}
        </>
      )}
      {platforms.map(([platform]) => (
        <div
          key={platform}
          id={`analytics-panel-${platform}`}
          role="tabpanel"
          aria-labelledby={`analytics-tab-${platform}`}
          tabIndex={0}
          hidden={selected !== platform}
        >
          <PlatformPosts
            platform={platform}
            active={active && selected === platform}
            notify={notify}
            status={status}
            go={go}
            details={details}
            embedded={embedded}
            refreshTick={refreshTicks[platform] ?? 0}
            onFetchingChange={selected === platform ? setIsRefreshing : undefined}
          />
        </div>
      ))}
    </section>
  );
}

function PlatformPosts({
  platform,
  active,
  notify,
  status,
  go,
  details,
  embedded,
  refreshTick,
  onFetchingChange,
}: Pick<TabProps, "active" | "notify"> & {
  platform: Platform;
  status?: TabProps["status"] | undefined;
  go?: TabProps["go"] | undefined;
  details: boolean;
  embedded: boolean;
  refreshTick: number;
  onFetchingChange?: ((fetching: boolean) => void) | undefined;
}) {
  const [pages, setPages]: State<string[]> = useState<string[]>([]);
  const cursor: string | undefined = pages.at(-1);
  const params: URLSearchParams = new URLSearchParams();
  if (cursor) params.set("cursor", cursor);
  if (details && platform === "youtube") params.set("daily", "1");
  const feedUrl: string = ANALYTICS_URL + platform;
  const refreshUrl: string = feedUrl + "/refresh";
  const url: string = feedUrl + (params.size ? "?" + params : "");
  const { data, error, isPending, isFetching, refetch }: ReturnType<typeof useApiView<AnalyticsPage>> =
    useApiView<AnalyticsPage>(url, active, notify);

  const [syncing, setSyncing]: State<boolean> = useState(false);
  const [syncProgress, setSyncProgress]: State<number> = useState(0);
  const [syncError, setSyncError]: State<string> = useState("");
  const initialSyncRequested: { current: boolean } = useRef(false);
  const refreshController: { current: AbortController | null } = useRef<AbortController | null>(null);

  useEffect(() => () => refreshController.current?.abort(), []);

  useEffect(() => {
    onFetchingChange?.(isFetching || syncing);
  }, [isFetching, syncing, onFetchingChange]);

  const triggerRefresh: () => Promise<void> = async () => {
    if (refreshController.current) return;
    const controller: AbortController = new AbortController();
    refreshController.current = controller;
    initialSyncRequested.current = true;
    setSyncError("");
    setSyncing(true);
    setSyncProgress(15);
    try {
      const result: { synced?: number } = await api(refreshUrl, {
        method: "POST",
        signal: controller.signal,
      });
      const delays: number[] = result.synced === undefined ? [0, 2000, 3000] : [0];
      for (const [index, delay] of delays.entries()) {
        if (delay) await new Promise<void>((resolve) => window.setTimeout(resolve, delay));
        if (controller.signal.aborted) return;
        setSyncProgress(40 + Math.floor((60 * index) / delays.length));
        await refetch({ throwOnError: true });
      }
    } catch (err) {
      if (!controller.signal.aborted) {
        const message: string = (err as Error).message;
        setSyncError(message);
        notify(message, "error");
      }
    } finally {
      refreshController.current = null;
      setSyncing(false);
      setSyncProgress(0);
    }
  };

  useEffect(() => {
    if (refreshTick > 0) void triggerRefresh();
  }, [refreshTick]);

  useEffect(() => {
    // GET reads saved posts only. Bootstrap an empty channel once, even with local jobs disabled.
    if (
      !active ||
      ((platform === "instagram" || platform === "facebook") && !status?.meta) ||
      cursor ||
      isFetching ||
      error ||
      data?.posts.length !== 0
    )
      return;
    if (!initialSyncRequested.current) void triggerRefresh();
  }, [platform, active, cursor, isFetching, error, data, status?.meta]);

  return (
    <>
      {!embedded && (
        <div className={styles.toolbar}>
          <p>{tr(platform === "youtube" ? I18N_KEYS.DASHBOARD_UPLOADS : I18N_KEYS.POSTS)}</p>
          <Button disabled={isFetching || syncing} onClick={() => void triggerRefresh()}>
            {tr(isFetching || syncing ? I18N_KEYS.REFRESHING : I18N_KEYS.REFRESH)}
          </Button>
        </div>
      )}
      {syncing && (
        <div className={sharedClasses.progress}>
          <ProgressBar label={tr(I18N_KEYS.FETCHING)} value={syncProgress} max={100} indeterminatePercent={3} />
          <span className={joinClasses(sharedClasses.small, sharedClasses.muted)}>{syncProgress}%</span>
        </div>
      )}
      {isPending && !error && <StatusMessage tone="loading" />}
      {error && <StatusMessage tone="error">{translateExternalText(error.message)}</StatusMessage>}
      {data?.historyError && <StatusMessage tone="error">{translateExternalText(data.historyError)}</StatusMessage>}
      {syncError && !error && (
        <StatusMessage tone="error">
          {translateExternalText(syncError)}{" "}
          {go && <LinkButton onClick={() => go("setup")}>{tr(I18N_KEYS.OPEN_SETTINGS)}</LinkButton>}
        </StatusMessage>
      )}
      {data && !data.posts.length && !syncing && !syncError && !error && (
        <StatusMessage>
          {(platform === "instagram" || platform === "facebook") && status && !status.meta ? (
            <>
              Not connected to {platform === "instagram" ? tr(I18N_KEYS.INSTAGRAM) : tr(I18N_KEYS.FACEBOOK)} yet.{" "}
              {go && <LinkButton onClick={() => go("setup")}>{tr(I18N_KEYS.OPEN_SETTINGS)}</LinkButton>}
            </>
          ) : (
            <>
              {tr(platform === "tiktok" ? I18N_KEYS.DASHBOARD_TIKTOK_EMPTY : I18N_KEYS.DASHBOARD_EMPTY)}{" "}
              {go && <LinkButton onClick={() => go("setup")}>{tr(I18N_KEYS.OPEN_SETTINGS)}</LinkButton>}
            </>
          )}
        </StatusMessage>
      )}
      <div className={joinClasses(styles.posts, details && styles.detailsGrid)}>
        {data?.posts.map((post) => (
          <AnalyticsPost key={post.id} post={post} details={details} />
        ))}
      </div>
      {(pages.length > 0 || !!data?.next) && (
        <div className={styles.pagination} aria-label={tr(I18N_KEYS.DASHBOARD_PAGINATION)} role="group">
          <Button disabled={!pages.length || isFetching} onClick={() => setPages(pages.slice(0, -1))}>
            {tr(I18N_KEYS.DASHBOARD_PREVIOUS_PAGE)}
          </Button>
          <Button disabled={!data?.next || isFetching} onClick={() => data?.next && setPages([...pages, data.next])}>
            {tr(I18N_KEYS.DASHBOARD_NEXT_PAGE)}
          </Button>
        </div>
      )}
    </>
  );
}
