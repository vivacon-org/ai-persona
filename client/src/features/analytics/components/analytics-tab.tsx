import { useCallback, useEffect, useRef, useState, type KeyboardEvent } from "react";
import { useQueryClient, type QueryClient } from "@tanstack/react-query";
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
// Returning to page one should use the batch response without an immediate GET.
const REFRESH_FRESH_MS: number = 1000;
const platformLabels: Record<Platform, TranslationKey> = {
  instagram: I18N_KEYS.INSTAGRAM,
  facebook: I18N_KEYS.FACEBOOK,
  youtube: I18N_KEYS.YOUTUBE,
  tiktok: I18N_KEYS.TIKTOK,
};
const platforms: readonly Platform[] = Object.keys(platformLabels) as Platform[];

function platformError(platform: Platform, message: string): string {
  const label: string = tr(platformLabels[platform]);
  const text: string = translateExternalText(message.replace(/^Meta:\s*/i, "")).trim();
  const detail: string = text.replace(new RegExp("^" + platform + "(?:\\s*:\\s*|\\s+)", "i"), "");
  return `${label}: ${detail}`;
}

type RefreshResult = { platform: Platform } & ({ page: AnalyticsPage } | { error: string });
type PageStacks = Partial<Record<Platform, string[]>>;
type RefreshErrors = Partial<Record<Platform, string>>;

function pageUrl(platform: Platform, cursor: string | undefined, details: boolean): string {
  const params: URLSearchParams = new URLSearchParams();
  if (cursor) params.set("cursor", cursor);
  if (details && platform === "youtube") params.set("daily", "1");
  return ANALYTICS_URL + platform + (params.size ? "?" + params : "");
}

function clearOtherPages(client: QueryClient, platform: Platform, keep: string): void {
  const base: string = ANALYTICS_URL + platform;
  client.removeQueries({
    queryKey: ["api"],
    predicate: ({ queryKey }) => {
      const path: string = typeof queryKey[1] === "string" ? queryKey[1] : "";
      return path !== keep && (path === base || path.startsWith(base + "?"));
    },
  });
}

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
  const client: QueryClient = useQueryClient();
  const [pages, setPages]: State<PageStacks> = useState({});
  const [refreshingAll, setRefreshingAll]: State<boolean> = useState(false);
  const [refreshErrors, setRefreshErrors]: State<RefreshErrors | null> = useState<RefreshErrors | null>(null);

  async function refreshAll(): Promise<void> {
    setRefreshingAll(true);
    const params: URLSearchParams = new URLSearchParams();
    if (details) params.set("daily", "1");
    try {
      const { results }: { results: RefreshResult[] } = await api(
        ANALYTICS_URL + "refresh" + (params.size ? "?" + params : ""),
        { method: "POST" },
      );
      const errors: RefreshErrors = {};
      const messages: string[] = [];
      const remainingPages: PageStacks = { ...pages };
      for (const result of results) {
        const { platform }: RefreshResult = result;
        if ("error" in result) {
          errors[platform] = result.error;
          messages.push(platformError(platform, result.error));
        } else {
          const url: string = pageUrl(platform, undefined, details);
          clearOtherPages(client, platform, url);
          client.setQueryData(["api", url], result.page);
          delete remainingPages[platform];
        }
      }
      setPages(remainingPages);
      setRefreshErrors(errors);
      if (messages.length) notify(messages.join("\n"), "error");
    } catch (error) {
      notify((error as Error).message, "error");
    } finally {
      setRefreshingAll(false);
    }
  }
  const [busy, setBusy]: State<Partial<Record<Platform, boolean>>> = useState({});
  const onFetchingChange: (platform: Platform, fetching: boolean) => void = useCallback(
    (platform: Platform, fetching: boolean) => {
      setBusy((previous) => (previous[platform] === fetching ? previous : { ...previous, [platform]: fetching }));
    },
    [],
  );
  const isRefreshing: boolean = refreshingAll || Object.values(busy).some(Boolean);
  const refreshButton: React.JSX.Element = (
    <Button disabled={isRefreshing} onClick={() => void refreshAll()}>
      {tr(isRefreshing ? I18N_KEYS.REFRESHING : I18N_KEYS.REFRESH_ALL)}
    </Button>
  );

  function moveTab(event: KeyboardEvent<HTMLButtonElement>, index: number): void {
    const last: number = platforms.length - 1;
    const movement: Record<string, number> = {
      ArrowLeft: index === 0 ? last : index - 1,
      ArrowRight: index === last ? 0 : index + 1,
      Home: 0,
      End: last,
    };
    const next: number | undefined = movement[event.key];
    const platform: Platform | undefined = next === undefined ? undefined : platforms[next];
    if (!platform) return;
    event.preventDefault();
    setSelected(platform);
    document.getElementById(`analytics-tab-${platform}`)?.focus();
  }

  const detailsSwitch: React.JSX.Element = (
    <Button
      className={styles.feedSwitch}
      role="switch"
      disabled={refreshingAll}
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
      {platforms.map((platform, index) => (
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
          {tr(platformLabels[platform])}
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
            {refreshButton}
          </div>
        </div>
      ) : (
        <>
          <PageHeader title={tr(I18N_KEYS.DASHBOARD)}>{detailsSwitch}</PageHeader>
          {platformTabs}
          <div className={styles.toolbar}>
            <p>{tr(selected === "youtube" ? I18N_KEYS.DASHBOARD_UPLOADS : I18N_KEYS.POSTS)}</p>
            {refreshButton}
          </div>
        </>
      )}
      {platforms.map((platform) => (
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
            pages={pages[platform] ?? []}
            setPages={(next) => setPages((current) => ({ ...current, [platform]: next }))}
            refreshingAll={refreshingAll}
            refreshError={refreshErrors === null ? undefined : (refreshErrors[platform] ?? "")}
            onFetchingChange={onFetchingChange}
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
  pages,
  setPages,
  refreshingAll,
  refreshError,
  onFetchingChange,
}: Pick<TabProps, "active" | "notify"> & {
  platform: Platform;
  status?: TabProps["status"] | undefined;
  go?: TabProps["go"] | undefined;
  details: boolean;
  pages: string[];
  setPages: (pages: string[]) => void;
  refreshingAll: boolean;
  refreshError: string | undefined;
  onFetchingChange: (platform: Platform, fetching: boolean) => void;
}) {
  const client: QueryClient = useQueryClient();
  const cursor: string | undefined = pages.at(-1);
  const refreshUrl: string = ANALYTICS_URL + platform + "/refresh";
  const url: string = pageUrl(platform, cursor, details);
  const notifyError: TabProps["notify"] = useCallback(
    (message: string) => notify(platformError(platform, message), "error"),
    [platform, notify],
  );
  const { data, error, isPending, isFetching, refetch }: ReturnType<typeof useApiView<AnalyticsPage>> =
    useApiView<AnalyticsPage>(url, active, notifyError, refreshError === "" ? REFRESH_FRESH_MS : 0);

  const [syncing, setSyncing]: State<boolean> = useState(false);
  const [syncProgress, setSyncProgress]: State<number> = useState(0);
  const [initialError, setSyncError]: State<string> = useState("");
  const syncError: string = refreshError ?? initialError;
  const initialSyncRequested: { current: boolean } = useRef(false);
  const refreshController: { current: AbortController | null } = useRef<AbortController | null>(null);

  useEffect(() => () => refreshController.current?.abort(), []);

  useEffect(() => {
    onFetchingChange(platform, isFetching || syncing);
  }, [platform, isFetching, syncing, onFetchingChange]);

  const triggerRefresh: () => Promise<void> = async () => {
    if (refreshController.current) return;
    const controller: AbortController = new AbortController();
    refreshController.current = controller;
    initialSyncRequested.current = true;
    setSyncError("");
    setSyncing(true);
    setSyncProgress(15);
    try {
      await api(refreshUrl, { method: "POST", signal: controller.signal });
      if (controller.signal.aborted) return;
      clearOtherPages(client, platform, url);
      setSyncProgress(75);
      await refetch({ throwOnError: true });
    } catch (err) {
      if (!controller.signal.aborted) {
        const message: string = (err as Error).message;
        setSyncError(message);
        notifyError(message);
      }
    } finally {
      refreshController.current = null;
      setSyncing(false);
      setSyncProgress(0);
    }
  };

  useEffect(() => {
    // GET reads saved posts only. Bootstrap an empty channel once, even with local jobs disabled.
    if (
      !active ||
      refreshingAll ||
      refreshError !== undefined ||
      ((platform === "instagram" || platform === "facebook") && !status?.meta) ||
      cursor ||
      isFetching ||
      error ||
      data?.posts.length !== 0
    )
      return;
    if (!initialSyncRequested.current) void triggerRefresh();
  }, [platform, active, cursor, isFetching, error, data, status?.meta, refreshingAll, refreshError]);

  return (
    <>
      {syncing && (
        <div className={sharedClasses.progress}>
          <ProgressBar label={tr(I18N_KEYS.FETCHING)} value={syncProgress} max={100} indeterminatePercent={3} />
          <span className={joinClasses(sharedClasses.small, sharedClasses.muted)}>{syncProgress}%</span>
        </div>
      )}
      {isPending && !error && <StatusMessage tone="loading" />}
      {error && <StatusMessage tone="error">{platformError(platform, error.message)}</StatusMessage>}
      {data?.historyError && <StatusMessage tone="error">{platformError(platform, data.historyError)}</StatusMessage>}
      {syncError && !error && (
        <StatusMessage tone="error">
          {platformError(platform, syncError)}{" "}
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
          <Button disabled={!pages.length || isFetching || refreshingAll} onClick={() => setPages(pages.slice(0, -1))}>
            {tr(I18N_KEYS.DASHBOARD_PREVIOUS_PAGE)}
          </Button>
          <Button
            disabled={!data?.next || isFetching || refreshingAll}
            onClick={() => data?.next && setPages([...pages, data.next])}
          >
            {tr(I18N_KEYS.DASHBOARD_NEXT_PAGE)}
          </Button>
        </div>
      )}
    </>
  );
}
