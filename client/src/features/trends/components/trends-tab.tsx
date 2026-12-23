import classes from "@/shared/styles/classes";
import { joinClasses } from "@/shared/styles/join-classes";
import { I18N_KEYS, tr } from "@/shared/i18n";
import type { State, TabProps } from "@/shared/types";
import { useEffect, useRef, useState, type JSX, type RefObject } from "react";
import { errorMessage, featureReady, ago, compact, typing, HOT } from "@/shared/utils";
import { api } from "@/shared/api";
import type { RankedPost, Source } from "@/features/trends/types";
import {
  FeatureNotice,
  LinkButton,
  MediaViewer,
  PageHeader,
  Card,
  Badge,
  Button,
  NativeSelect,
  RefreshBar,
  RefreshButton,
  Spinner,
  StatusMessage,
} from "@/shared/components";
import { useBusy } from "@/shared/hooks";

/** Slow enough for the server's limit of requests per user: each look may also load the posts again. */
const POLL_MS = 5_000;

type FetchProgress = {
  running: boolean;
  done: number;
  total: number;
  startedAt: number;
  queued?: boolean;
  summary: { posts: number; newPosts: number; errors: { source: string; error: string }[] } | null;
};

export function TrendsTab({ notify, go, active, refresh, status }: TabProps): JSX.Element {
  const [posts, setPosts]: State<RankedPost[] | null> = useState<RankedPost[] | null>(null);
  const [sources, setSources]: State<Source[]> = useState<Source[]>([]);
  const [filter, setFilter]: State<{ source: string; type: string; days: string }> = useState({
    source: "",
    type: "",
    days: "7",
  });
  const [busy, run]: readonly [
    string | null,
    (key: string, action: () => Promise<void>, onError: (message: string) => void) => Promise<void>,
  ] = useBusy();
  const [imgIndex, setImgIndex]: State<Record<string, number>> = useState<Record<string, number>>({});
  const [focus, setFocus]: State<number> = useState(-1); // keyboard: the card J/K moved to

  const STEP = 24; // cards added per scroll step (already loaded, no network)
  const [shown, setShown]: State<number> = useState<number>(STEP);
  const [more, setMore]: State<"idle" | "loading" | "paused"> = useState<"idle" | "loading" | "paused">("idle");
  const emptyLoads: RefObject<number> = useRef(0);
  const loadView: () => Promise<void> = () =>
    api<{ sources: Source[]; trends: RankedPost[] }>(`/api/trends/view?${new URLSearchParams(filter)}`)
      .then((view) => {
        setSources(view.sources);
        setPosts(view.trends);
      })
      .catch((error) => notify(error.message, "error"));
  const load: () => Promise<void> = () => loadView();
  useEffect(() => {
    if (!active) return;
    setShown(STEP);
    setMore("idle");
    emptyLoads.current = 0;
    loadView();
  }, [filter]);

  const hasMore: boolean = filter.source.startsWith("kind:")
    ? sources.some((source) => source.active && source.nextCursor && source.kind === filter.source.slice(5))
    : filter.source
      ? !!sources.find((source) => source.id === filter.source)?.nextCursor
      : sources.some((source) => source.active && source.nextCursor);

  // Next page from the network. Cards already on screen keep their place; new ones are added below.
  const loadMore: () => Promise<void> = async () => {
    setMore("loading");
    try {
      const response: { newPosts: number; hasMore: boolean } = await api<{ newPosts: number; hasMore: boolean }>(
        "/api/trends/more",
        { json: { source: filter.source } },
      );
      const { trends: fresh, sources: nextSources }: { sources: Source[]; trends: RankedPost[] } = await api<{
        sources: Source[];
        trends: RankedPost[];
      }>(`/api/trends/view?${new URLSearchParams(filter)}`);
      setPosts((prev) => {
        const byId: Map<string, RankedPost> = new Map(fresh.map((post) => [post.id, post]));
        const kept: RankedPost[] = (prev ?? []).filter((post) => byId.has(post.id)).map((post) => byId.get(post.id)!);
        const keptIds: Set<string> = new Set(kept.map((post) => post.id));
        setShown((currentShown) => Math.max(currentShown, kept.length + STEP));
        return [...kept, ...fresh.filter((post) => !keptIds.has(post.id))];
      });
      setSources(nextSources);
      emptyLoads.current = response.newPosts ? 0 : emptyLoads.current + 1;
      setMore(emptyLoads.current >= 3 ? "paused" : "idle"); // stop auto-loading after 3 empty pages
    } catch (error) {
      notify(errorMessage(error), "error");
      setMore("paused");
    }
  };

  // Infinite scroll: when the bottom comes near, show more cards; when all are shown, ask the network for more.
  const [atBottom, setAtBottom]: State<boolean> = useState(false);
  const sentinel: RefObject<HTMLDivElement | null> = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const element: HTMLDivElement | null = sentinel.current;
    if (!element) return;
    const observer: IntersectionObserver = new IntersectionObserver(
      ([entry]) => setAtBottom(Boolean(entry?.isIntersecting)),
      { rootMargin: "800px 0px" },
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, [posts !== null]);
  useEffect(() => {
    if (!atBottom || !posts || more !== "idle" || busy === "fetch") return;
    if (shown < posts.length) setShown((currentShown) => currentShown + STEP);
    else if (hasMore && featureReady(status, "trends")) loadMore();
  }, [atBottom, posts, shown, more, hasMore, busy, status]);
  const pendingWatch: RefObject<boolean> = useRef(false);
  useEffect(() => {
    if (!active) return;
    let cancelled: boolean = false;
    api<{ sources: Source[]; trends: RankedPost[] }>(`/api/trends/view?${new URLSearchParams(filter)}`)
      .then(async ({ sources: loadedSources, trends }) => {
        if (cancelled) return;
        setSources(loadedSources);
        const specific: boolean | "" = filter.source && !filter.source.startsWith("kind:");
        if (specific && !loadedSources.some((source) => source.id === filter.source && source.active)) {
          setFilter((currentFilter) => ({ ...currentFilter, source: "" }));
        } else {
          setPosts(trends);
        }
        // If a newly added source hasn't finished its background fetch yet, poll briefly until its posts arrive.
        const pending: string[] = loadedSources
          .filter((source) => source.active && source.lastFetchedAt === null && !source.lastError)
          .map((source) => source.id);
        if (!pending.length || pendingWatch.current || busy === "fetch") return;
        pendingWatch.current = true;
        const startedAt: number = Date.now();
        let seen: number = 0;
        setProgress({ running: true, done: 0, total: pending.length, startedAt, queued: true, summary: null });
        try {
          for (let attempt: number = 0; attempt < 6 && !cancelled; attempt++) {
            await new Promise((resolve) => setTimeout(resolve, POLL_MS));
            if (cancelled) break;
            const fresh: Source[] = await api<Source[]>("/api/sources");
            if (cancelled) break;
            setSources(fresh);
            const done: number = pending.filter((id) => {
              const source: Source | undefined = fresh.find((item) => item.id === id);
              return !source || source.lastFetchedAt !== null || !!source.lastError;
            }).length;
            setProgress({ running: true, done, total: pending.length, startedAt, queued: true, summary: null });
            if (done !== seen) {
              seen = done;
              load();
            }
            if (done >= pending.length) break;
          }
        } finally {
          pendingWatch.current = false;
          if (!cancelled) setProgress(null);
        }
      })
      .catch((error) => !cancelled && notify(error.message, "error"));
    return () => {
      cancelled = true;
    };
  }, [active]);

  const lastFetch: number = Math.max(0, ...sources.map((source) => source.lastFetchedAt ?? 0));
  const [progress, setProgress]: State<FetchProgress | null> = useState<FetchProgress | null>(null);
  const refreshing: boolean = busy === "fetch" || progress !== null;
  const [tick, setTick]: State<number> = useState(0);
  useEffect(() => {
    if (!progress?.running) return;
    const intervalId: number = window.setInterval(() => setTick((count) => count + 1), 1000);
    return () => clearInterval(intervalId);
  }, [progress?.running]);

  // Follows a running fetch on Node (started here, by the timer, or in another tab).
  const follow: () => Promise<void> = async () => {
    let seen: number = -1;
    for (let attempt: number = 0; attempt < 36; attempt++) {
      const currentProgress: FetchProgress = await api<FetchProgress>("/api/trends/progress");
      setProgress(currentProgress.running ? currentProgress : null);
      if (currentProgress.done !== seen) {
        seen = currentProgress.done;
        load();
      }
      if (!currentProgress.running) {
        if (currentProgress.summary) {
          const summary: { posts: number; newPosts: number; errors: { source: string; error: string }[] } =
            currentProgress.summary;
          notify(
            tr(I18N_KEYS.POSTS_NEW, {
              value1: summary.posts,
              value2: summary.newPosts,
              value3: summary.errors.length
                ? tr(I18N_KEYS.SOURCES_FAILED_SEE_SETTINGS, { value1: summary.errors.length })
                : "",
            }),
            summary.errors.length ? "error" : "ok",
          );
        }
        setSources(await api<Source[]>("/api/sources"));
        return;
      }
      await new Promise((resolve) => setTimeout(resolve, POLL_MS));
    }
    setProgress(null);
    notify(tr(I18N_KEYS.FETCH_TAKING_LONGER_THAN));
  };

  // Follows a queued fetch on Cloudflare by polling /api/sources for updated lastFetchedAt timestamps.
  const followQueued: (total: number) => Promise<void> = async (total: number) => {
    if (total <= 0) {
      await Promise.all([load(), api<Source[]>("/api/sources").then(setSources)]);
      return notify(tr(I18N_KEYS.NOTHING_QUEUED_FETCH_RIGHT));
    }
    const startedAt: number = Date.now();
    let seen: number = 0;
    setProgress({ running: true, done: 0, total, startedAt, queued: true, summary: null });
    for (let attempt: number = 0; attempt < 12; attempt++) {
      await new Promise((resolve) => setTimeout(resolve, POLL_MS));
      const latestSources: Source[] = await api<Source[]>("/api/sources");
      setSources(latestSources);
      const updated: Source[] = latestSources.filter(
        (source) => source.active && (source.lastFetchedAt ?? 0) >= startedAt,
      );
      const done: number = Math.min(total, updated.length);
      setProgress({ running: true, done, total, startedAt, queued: true, summary: null });
      if (done !== seen) {
        seen = done;
        load();
      }
      if (done >= total) {
        setProgress(null);
        const failed: number = updated.filter((source) => source.lastError).length;
        notify(
          tr(I18N_KEYS.UPDATED_SOURCE_S, {
            value1: done,
            value2: failed ? tr(I18N_KEYS.VALUE1_FAILED_SEE_SETTINGS, { value1: failed }) : "",
          }),
          failed ? "error" : "ok",
        );
        return;
      }
    }
    setProgress(null);
    await load();
    notify(
      tr(I18N_KEYS.STILL_UPDATING_BACKGROUND_DONE, {
        value1: seen,
        value2: total,
      }),
    );
  };

  useEffect(() => {
    api<FetchProgress>("/api/trends/progress")
      .then((currentProgress) => {
        if (currentProgress.running) run("fetch", follow, (message) => notify(message, "error"));
      })
      .catch(() => {});
  }, []);
  const fetchNow: () => Promise<void> = () =>
    run(
      "fetch",
      async () => {
        const response: { started?: boolean; queued?: number; skipped?: boolean } = await api<{
          started?: boolean;
          queued?: number;
          skipped?: boolean;
        }>("/api/trends/fetch", { json: {} });
        if (response.skipped) {
          const [latestSources] = await Promise.all([api<Source[]>("/api/sources"), load()]);
          setSources(latestSources);
          const newest: number = Math.max(
            0,
            ...latestSources.filter((source) => source.active).map((source) => source.lastFetchedAt ?? 0),
          );
          const waitMin: number = newest ? Math.max(1, Math.ceil((newest + 15 * 60_000 - Date.now()) / 60_000)) : 15;
          return notify(
            newest
              ? tr(I18N_KEYS.EVERYTHING_CHECKED_NEXT_REFRESH, {
                  value1: ago(newest),
                  value2: waitMin,
                })
              : tr(I18N_KEYS.NO_ACTIVE_SOURCES_FETCH),
          );
        }
        if (response.queued !== undefined) return followQueued(response.queued);
        await follow();
      },
      (message) => notify(message, "error"),
    );

  const pick: (post: RankedPost) => void = (post: RankedPost) => {
    const mediaIndex: number = imgIndex[post.id] ?? 0;
    run(
      post.id,
      async () => {
        await api(`/api/trends/${post.id}/pick`, { json: { mediaIndex } });
        setPosts((all) => all?.filter((item) => item.id !== post.id) ?? null);
        refresh();
        notify(
          post.media.length > 1
            ? tr(I18N_KEYS.IMAGE_MOVED_STUDIO, { value1: mediaIndex + 1 })
            : tr(I18N_KEYS.MOVED_TO_STUDIO),
          "ok",
          {
            label: I18N_KEYS.OPEN,
            run: () => go("candidates"),
          },
        );
      },
      (message) => notify(message, "error"),
    );
  };
  const skip: (post: RankedPost) => Promise<void> = (post: RankedPost) =>
    run(
      post.id,
      async () => {
        await api(`/api/trends/${post.id}/skip`, { method: "POST" });
        setPosts((all) => all?.filter((item) => item.id !== post.id) ?? null);
        notify(tr(I18N_KEYS.SKIPPED), "ok", {
          label: I18N_KEYS.UNDO,
          run: () =>
            api(`/api/trends/${post.id}/unskip`, { method: "POST" })
              .then(load)
              .catch((error) => notify(error.message, "error")),
        });
      },
      (message) => notify(message, "error"),
    );

  // Keyboard triage: J / K next / previous card, ← → image, P pick, S skip, O open the original.
  const visible: RankedPost[] = posts?.slice(0, shown) ?? [];
  useEffect(() => {
    if (!active) return;
    const handleKeyDown: (event: KeyboardEvent) => void = (event: KeyboardEvent) => {
      if (
        typing(event) ||
        event.metaKey ||
        event.ctrlKey ||
        event.altKey ||
        document.querySelector(`.${classes.modal}`)
      )
        return;
      const pressedKey: string = event.key.toLowerCase();
      const currentPost: RankedPost | undefined = visible[focus];
      if (pressedKey === "j" || pressedKey === "k") {
        const nextFocus: number = Math.max(0, Math.min(visible.length - 1, focus + (pressedKey === "j" ? 1 : -1)));
        setFocus(nextFocus);
        document
          .getElementById("trend-" + visible[nextFocus]?.id)
          ?.scrollIntoView({ block: "center", behavior: "smooth" });
      } else if (!currentPost) return;
      else if (pressedKey === "arrowright" || pressedKey === "arrowleft") {
        const mediaCount: number = currentPost.media.length;
        const currentIndex: number = imgIndex[currentPost.id] ?? 0;
        setImgIndex({
          ...imgIndex,
          [currentPost.id]: (currentIndex + (pressedKey === "arrowright" ? 1 : mediaCount - 1)) % mediaCount,
        });
      } else if (pressedKey === "p" && !busy) pick(currentPost);
      else if (pressedKey === "s" && !busy) skip(currentPost);
      else if (pressedKey === "o") open(currentPost.permalink, "_blank", "noreferrer");
      else return;
      event.preventDefault();
    };
    addEventListener("keydown", handleKeyDown);
    return () => removeEventListener("keydown", handleKeyDown);
  }, [active, visible, focus, imgIndex, busy]);

  return (
    <section>
      <PageHeader
        title={tr(I18N_KEYS.TRENDS)}
        description={tr(I18N_KEYS.RANKED_GROWTH_PER_HOUR) + " " + (lastFetch ? ago(lastFetch) : tr(I18N_KEYS.NEVER))}
      >
        <RefreshButton
          refreshing={refreshing}
          disabled={!!busy || !featureReady(status, "trends")}
          onClick={() => void fetchNow()}
        />
      </PageHeader>
      <div className={joinClasses(classes.bar, classes.filters)}>
        <NativeSelect
          aria-label={tr(I18N_KEYS.SOURCE)}
          value={filter.source}
          onChange={(source) => setFilter({ ...filter, source })}
          options={[
            { value: "", label: tr(I18N_KEYS.ALL_SOURCES) },
            { value: "kind:account", label: tr(I18N_KEYS.ALL_ACCOUNTS) },
            { value: "kind:hashtag", label: tr(I18N_KEYS.ALL_HASHTAGS) },
            ...sources.map((source) => ({
              value: source.id,
              label: (source.kind === "account" ? "@" : "#") + source.name,
            })),
          ]}
        />
        <NativeSelect
          aria-label={tr(I18N_KEYS.MEDIA_TYPE)}
          value={filter.type}
          onChange={(type) => setFilter({ ...filter, type })}
          options={[
            { value: "", label: tr(I18N_KEYS.ALL_TYPES) },
            { value: "carousel", label: tr(I18N_KEYS.CAROUSELS) },
            { value: "image", label: tr(I18N_KEYS.SINGLE_IMAGES) },
            { value: "video", label: tr(I18N_KEYS.VIDEOS) },
          ]}
        />
        <NativeSelect
          aria-label={tr(I18N_KEYS.DATE_RANGE)}
          value={filter.days}
          onChange={(days) => setFilter({ ...filter, days })}
          options={[
            { value: "2", label: tr(I18N_KEYS.LAST_2_DAYS) },
            { value: "7", label: tr(I18N_KEYS.LAST_7_DAYS) },
            { value: "14", label: tr(I18N_KEYS.LAST_14_DAYS) },
            { value: "30", label: tr(I18N_KEYS.LAST_30_DAYS) },
          ]}
        />
        <span className={joinClasses(classes.small, classes.muted, classes.keys)} title={tr(I18N_KEYS.KEYBOARD)}>
          {tr(I18N_KEYS.KEYS_J_K_MOVE)}
        </span>
      </div>
      <FeatureNotice status={status} feature="trends" go={go} />
      <RefreshBar refreshing={refreshing} done={progress?.done ?? 0} total={progress?.total ?? 0}>
        {progress && (
          <span className={joinClasses(classes.small, classes.muted)} data-tick={tick}>
            {progress.queued ? tr(I18N_KEYS.UPDATING_VIA_CLOUDFLARE_QUEUE) + " " : tr(I18N_KEYS.READING_SOURCES) + " "}
            {progress.done}/{progress.total || "?"} {tr(I18N_KEYS.SOURCES)}{" "}
            {Math.max(0, Math.round((Date.now() - progress.startedAt) / 1000))} {tr(I18N_KEYS.S)}
            {progress.queued ? " " + tr(I18N_KEYS.CHECKING_EVERY_5_S) : " " + tr(I18N_KEYS.NUMBER_4_SOURCES_TIME)}
          </span>
        )}
      </RefreshBar>
      {!posts ? (
        <StatusMessage tone="loading" />
      ) : posts.length === 0 ? (
        <StatusMessage>{tr(I18N_KEYS.NO_POSTS_PRESS_REFRESH)}</StatusMessage>
      ) : (
        <div className={classes.grid}>
          {visible.map((post, cardIndex) => {
            const source: Source | undefined = sources.find((item) => item.id === post.sourceId);
            return (
              <TrendCard
                key={post.id}
                post={post}
                {...(source ? { source } : {})}
                busy={busy}
                focused={cardIndex === focus}
                index={imgIndex[post.id] ?? 0}
                onIndex={(nextIndex) => setImgIndex({ ...imgIndex, [post.id]: nextIndex })}
                onPick={() => pick(post)}
                onSkip={() => skip(post)}
                onFocus={() => setFocus(cardIndex)}
              />
            );
          })}
          {more === "loading" &&
            Array.from({ length: 4 }, (_, skeletonIndex) => (
              <div key={"sk" + skeletonIndex} className={joinClasses(classes.card, classes.skeleton)} />
            ))}
        </div>
      )}
      <div ref={sentinel} className={joinClasses(classes.moreRow, classes.small, classes.muted)}>
        {!posts ? null : more === "loading" ? (
          <>
            <Spinner /> {tr(I18N_KEYS.LOADING_MORE_POSTS)}
          </>
        ) : shown < posts.length ? null : more === "paused" && hasMore ? (
          <Button
            onClick={() => {
              emptyLoads.current = 0;
              loadMore();
            }}
          >
            {tr(I18N_KEYS.LOAD_MORE_POSTS)}
          </Button>
        ) : hasMore ? null : posts.length ? (
          tr(I18N_KEYS.S_EVERYTHING_NOW_FETCH)
        ) : null}
      </div>
      <p className={joinClasses(classes.muted, classes.small)}>
        {tr(I18N_KEYS.PICKED_POSTS_GO_TO)}{" "}
        <LinkButton onClick={() => go("candidates")}>{tr(I18N_KEYS.STUDIO)}</LinkButton>.
      </p>
    </section>
  );
}

function TrendCard({
  post,
  source,
  busy,
  focused,
  index,
  onIndex,
  onPick,
  onSkip,
  onFocus,
}: {
  post: RankedPost;
  source?: Source;
  busy: string | null;
  focused: boolean;
  index: number;
  onIndex: (index: number) => void;
  onPick: () => void;
  onSkip: () => void;
  onFocus: () => void;
}) {
  const hot: boolean = post.boost >= 2;
  const multi: boolean = post.media.length > 1;
  return (
    <Card id={"trend-" + post.id} className={focused ? classes.focused : ""} onMouseDown={onFocus}>
      <div className={classes.mediaBadges}>
        <MediaViewer media={post.media} permalink={post.permalink} index={index} onIndex={onIndex} />
        <Badge
          tone={hot ? "hot" : "neutral"}
          title={post.boost >= HOT ? tr(I18N_KEYS.GROWING_FASTER_THAN_USUAL, { value1: HOT }) : undefined}
        >
          {post.boost >= HOT ? "🔥 " : ""}
          {post.boost.toFixed(1)}
          {tr(I18N_KEYS.USUAL)}
        </Badge>
      </div>
      <div className={classes.cardBody}>
        <div className={classes.row}>
          {source?.kind === "account" && (
            <Badge tone="acct" title={tr(I18N_KEYS.ACCOUNT_FOLLOW_RANKED_HIGHER)}>
              ★
            </Badge>
          )}
          <Badge>
            +{compact(Math.round(post.perHour))}
            {tr(I18N_KEYS.H)}
          </Badge>
          <Badge tone="light">
            {post.mediaType === "CAROUSEL_ALBUM"
              ? tr(I18N_KEYS.CAROUSEL_VALUE1, { value1: post.media.length })
              : post.productType === "REELS"
                ? tr(I18N_KEYS.REEL)
                : post.mediaType.toLowerCase()}
          </Badge>
        </div>
        <div className={joinClasses(classes.small, classes.muted, classes.metaLine)}>
          {[
            post.username ? "@" + post.username : source ? (source.kind === "account" ? "@" : "#") + source.name : "",
            ago(post.postedAt),
            post.likes === null ? tr(I18N_KEYS.LIKES_HIDDEN) : `♥ ${compact(post.likes)}`,
            `💬 ${compact(post.comments)}`,
          ]
            .filter(Boolean)
            .join(" · ")}
        </div>
        <p className={classes.caption} title={post.caption}>
          {post.caption.length > 160 ? post.caption.slice(0, 160).trimEnd() + "…" : post.caption}
        </p>
        <div className={classes.row}>
          <Button
            variant="primary"
            className={classes.grow}
            disabled={!!busy}
            onClick={onPick}
            title={tr(I18N_KEYS.IMAGE_SCREEN_BECOMES_REFERENCE)}
          >
            {busy === post.id
              ? "…"
              : multi
                ? tr(I18N_KEYS.PICK_IMAGE_VALUE1, { value1: index + 1 })
                : tr(I18N_KEYS.PICK)}
          </Button>
          <Button disabled={!!busy} onClick={onSkip}>
            {tr(I18N_KEYS.SKIP)}
          </Button>
          <a
            className={joinClasses(classes.button, classes.icon)}
            href={post.permalink}
            target="_blank"
            rel="noreferrer"
            aria-label={tr(I18N_KEYS.OPEN_THE_ORIGINAL_POST)}
            title={tr(I18N_KEYS.OPEN_ORIGINAL_POST_O)}
          >
            ↗
          </a>
        </div>
      </div>
    </Card>
  );
}
