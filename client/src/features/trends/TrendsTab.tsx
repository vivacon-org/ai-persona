import { useEffect, useRef, useState } from "react";
import { ago, api, compact, typing } from "@/shared/api/api";
import type { RankedPost, Source } from "./api";
import { LinkButton, MediaViewer, useBusy } from "@/shared/components/components";
import { HOT } from "@/shared/lib/constants";

interface FetchProgress {
  running: boolean;
  done: number;
  total: number;
  startedAt: number;
  queued?: boolean;
  summary: { posts: number; newPosts: number; errors: { source: string; error: string }[] } | null;
}
import type { TabProps } from "@/shared/types/tab";

export function TrendsTab({ notify, go, active, refresh }: TabProps) {
  const [posts, setPosts] = useState<RankedPost[] | null>(null);
  const [sources, setSources] = useState<Source[]>([]);
  const [filter, setFilter] = useState({ source: "", type: "", days: "7" });
  const [busy, run] = useBusy();
  const [imgIndex, setImgIndex] = useState<Record<string, number>>({});
  const [focus, setFocus] = useState(-1); // keyboard: the card J/K moved to

  const STEP = 24; // cards added per scroll step (already loaded, no network)
  const [shown, setShown] = useState(STEP);
  const [more, setMore] = useState<"idle" | "loading" | "paused">("idle");
  const emptyLoads = useRef(0);
  const loadView = () =>
    api<{ sources: Source[]; trends: RankedPost[] }>(`/api/trends/view?${new URLSearchParams(filter)}`)
      .then((view) => { setSources(view.sources); setPosts(view.trends); })
      .catch((error) => notify(error.message, "error"));
  const load = () => loadView();
  useEffect(() => {
    if (!active) return;
    setShown(STEP);
    setMore("idle");
    emptyLoads.current = 0;
    loadView();
  }, [filter]);

  const hasMore = filter.source.startsWith("kind:")
    ? sources.some((source) => source.active && source.nextCursor && source.kind === filter.source.slice(5))
    : filter.source
    ? !!sources.find((source) => source.id === filter.source)?.nextCursor
    : sources.some((source) => source.active && source.nextCursor);

  // Next page from Instagram. Cards already on screen keep their place; new ones are added below.
  const loadMore = async () => {
    setMore("loading");
    try {
      const response = await api<{ newPosts: number; hasMore: boolean }>("/api/trends/more", { json: { source: filter.source } });
      const { trends: fresh, sources: nextSources } = await api<{ sources: Source[]; trends: RankedPost[] }>(`/api/trends/view?${new URLSearchParams(filter)}`);
      setPosts((prev) => {
        const byId = new Map(fresh.map((post) => [post.id, post]));
        const kept = (prev ?? []).filter((post) => byId.has(post.id)).map((post) => byId.get(post.id)!);
        const keptIds = new Set(kept.map((post) => post.id));
        setShown((currentShown) => Math.max(currentShown, kept.length + STEP));
        return [...kept, ...fresh.filter((post) => !keptIds.has(post.id))];
      });
      setSources(nextSources);
      emptyLoads.current = response.newPosts ? 0 : emptyLoads.current + 1;
      setMore(emptyLoads.current >= 3 ? "paused" : "idle"); // stop auto-loading after 3 empty pages
    } catch (error) {
      notify((error as Error).message, "error");
      setMore("paused");
    }
  };

  // Infinite scroll: when the bottom comes near, show more cards; when all are shown, ask Instagram for more.
  const [atBottom, setAtBottom] = useState(false);
  const sentinel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const element = sentinel.current;
    if (!element) return;
    const observer = new IntersectionObserver(([entry]) => setAtBottom(Boolean(entry?.isIntersecting)), { rootMargin: "800px 0px" });
    observer.observe(element);
    return () => observer.disconnect();
  }, [posts !== null]);
  useEffect(() => {
    if (!atBottom || !posts || more !== "idle" || busy === "fetch") return;
    if (shown < posts.length) setShown((currentShown) => currentShown + STEP);
    else if (hasMore) loadMore();
  }, [atBottom, posts, shown, more, hasMore, busy]);
  const pendingWatch = useRef(false);
  useEffect(() => {
    if (!active) return;
    let cancelled = false;
    api<{ sources: Source[]; trends: RankedPost[] }>(`/api/trends/view?${new URLSearchParams(filter)}`).then(async ({ sources: loadedSources, trends }) => {
      if (cancelled) return;
      setSources(loadedSources);
      const specific = filter.source && !filter.source.startsWith("kind:");
      if (specific && !loadedSources.some((source) => source.id === filter.source && source.active)) {
        setFilter((currentFilter) => ({ ...currentFilter, source: "" }));
      } else {
        setPosts(trends);
      }
      // If a newly added source hasn't finished its background fetch yet, poll briefly until its posts arrive.
      const pending = loadedSources.filter((source) => source.active && source.lastFetchedAt === null && !source.lastError).map((source) => source.id);
      if (!pending.length || pendingWatch.current || busy === "fetch") return;
      pendingWatch.current = true;
      const startedAt = Date.now();
      let seen = 0;
      setProgress({ running: true, done: 0, total: pending.length, startedAt, queued: true, summary: null });
      try {
        for (let attempt = 0; attempt < 12 && !cancelled; attempt++) {
          await new Promise((resolve) => setTimeout(resolve, 2500));
          if (cancelled) break;
          const fresh = await api<Source[]>("/api/sources");
          if (cancelled) break;
          setSources(fresh);
          const done = pending.filter((id) => {
            const source = fresh.find((item) => item.id === id);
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
    }).catch((error) => !cancelled && notify(error.message, "error"));
    return () => { cancelled = true; };
  }, [active]);

  const lastFetch = Math.max(0, ...sources.map((source) => source.lastFetchedAt ?? 0));
  const [progress, setProgress] = useState<FetchProgress | null>(null);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (!progress?.running) return;
    const intervalId = setInterval(() => setTick((count) => count + 1), 1000);
    return () => clearInterval(intervalId);
  }, [progress?.running]);

  // Follows a running fetch on Node (started here, by the timer, or in another tab).
  const follow = async () => {
    let seen = -1;
    for (let attempt = 0; attempt < 120; attempt++) {
      const currentProgress = await api<FetchProgress>("/api/trends/progress");
      setProgress(currentProgress.running ? currentProgress : null);
      if (currentProgress.done !== seen) {
        seen = currentProgress.done;
        load();
      }
      if (!currentProgress.running) {
        if (currentProgress.summary) {
          const summary = currentProgress.summary;
          notify(`${summary.posts} posts, ${summary.newPosts} new${summary.errors.length ? `, ${summary.errors.length} sources failed (see Settings)` : ""}`, summary.errors.length ? "error" : "ok");
        }
        setSources(await api<Source[]>("/api/sources"));
        return;
      }
      await new Promise((resolve) => setTimeout(resolve, 1500));
    }
    setProgress(null);
    notify("Fetch is taking longer than expected. Click Refresh again in a moment.");
  };

  // Follows a queued fetch on Cloudflare by polling /api/sources for updated lastFetchedAt timestamps.
  const followQueued = async (total: number) => {
    if (total <= 0) {
      await Promise.all([load(), api<Source[]>("/api/sources").then(setSources)]);
      return notify("Nothing queued to fetch right now.");
    }
    const startedAt = Date.now();
    let seen = 0;
    setProgress({ running: true, done: 0, total, startedAt, queued: true, summary: null });
    for (let attempt = 0; attempt < 12; attempt++) {
      await new Promise((resolve) => setTimeout(resolve, 5000));
      const latestSources = await api<Source[]>("/api/sources");
      setSources(latestSources);
      const updated = latestSources.filter((source) => source.active && (source.lastFetchedAt ?? 0) >= startedAt);
      const done = Math.min(total, updated.length);
      setProgress({ running: true, done, total, startedAt, queued: true, summary: null });
      if (done !== seen) {
        seen = done;
        load();
      }
      if (done >= total) {
        setProgress(null);
        const failed = updated.filter((source) => source.lastError).length;
        notify(`Updated ${done} source(s)${failed ? `, ${failed} failed (see Settings)` : ""}`, failed ? "error" : "ok");
        return;
      }
    }
    setProgress(null);
    await load();
    notify(`Still updating in the background (${seen}/${total} done). Click Refresh again in a moment.`);
  };

  useEffect(() => {
    api<FetchProgress>("/api/trends/progress").then((currentProgress) => {
      if (currentProgress.running) run("fetch", follow, (message) => notify(message, "error"));
    }).catch(() => {});
  }, []);
  const fetchNow = () =>
    run("fetch", async () => {
      const response = await api<{ started?: boolean; queued?: number; skipped?: boolean }>("/api/trends/fetch", { json: {} });
      if (response.skipped) {
        const [latestSources] = await Promise.all([api<Source[]>("/api/sources"), load()]);
        setSources(latestSources);
        const newest = Math.max(0, ...latestSources.filter((source) => source.active).map((source) => source.lastFetchedAt ?? 0));
        const waitMin = newest ? Math.max(1, Math.ceil((newest + 15 * 60_000 - Date.now()) / 60_000)) : 15;
        return notify(newest
          ? `Everything was checked ${ago(newest)}. Next refresh in ~${waitMin} min.`
          : "No active sources to fetch. Add or resume one in Settings.");
      }
      if (response.queued !== undefined) return followQueued(response.queued);
      await follow();
    }, (message) => notify(message, "error"));

  const pick = (post: RankedPost) => {
    const mediaIndex = imgIndex[post.id] ?? 0;
    run(post.id, async () => {
      await api(`/api/trends/${post.id}/pick`, { json: { mediaIndex } });
      setPosts((all) => all?.filter((item) => item.id !== post.id) ?? null);
      refresh();
      notify(post.media.length > 1 ? `Image ${mediaIndex + 1} moved to Studio` : "Moved to Studio", "ok", { label: "Open", run: () => go("candidates") });
    }, (message) => notify(message, "error"));
  };
  const skip = (post: RankedPost) =>
    run(post.id, async () => {
      await api(`/api/trends/${post.id}/skip`, { method: "POST" });
      setPosts((all) => all?.filter((item) => item.id !== post.id) ?? null);
      notify("Skipped", "ok", {
        label: "Undo",
        run: () => api(`/api/trends/${post.id}/unskip`, { method: "POST" }).then(load).catch((error) => notify(error.message, "error")),
      });
    }, (message) => notify(message, "error"));

  // Keyboard triage: J / K next / previous card, ← → image, P pick, S skip, O open on Instagram.
  const visible = posts?.slice(0, shown) ?? [];
  useEffect(() => {
    if (!active) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (typing(event) || event.metaKey || event.ctrlKey || event.altKey || document.querySelector(".modal")) return;
      const pressedKey = event.key.toLowerCase();
      const currentPost = visible[focus];
      if (pressedKey === "j" || pressedKey === "k") {
        const nextFocus = Math.max(0, Math.min(visible.length - 1, focus + (pressedKey === "j" ? 1 : -1)));
        setFocus(nextFocus);
        document.getElementById("trend-" + visible[nextFocus]?.id)?.scrollIntoView({ block: "center", behavior: "smooth" });
      } else if (!currentPost) return;
      else if (pressedKey === "arrowright" || pressedKey === "arrowleft") {
        const mediaCount = currentPost.media.length;
        const currentIndex = imgIndex[currentPost.id] ?? 0;
        setImgIndex({ ...imgIndex, [currentPost.id]: (currentIndex + (pressedKey === "arrowright" ? 1 : mediaCount - 1)) % mediaCount });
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
      <header className="bar">
        <h1>Trends</h1>
        <span className="muted">Ranked by growth per hour compared with each source's usual. Last fetch: {lastFetch ? ago(lastFetch) : "never"}</span>
        <div className="grow" />
      </header>
      <div className="bar filters">
        <select value={filter.source} onChange={(event) => setFilter({ ...filter, source: event.target.value })}>
          <option value="">All sources</option>
          <option value="kind:account">All accounts</option>
          <option value="kind:hashtag">All hashtags</option>
          {sources.map((source) => (
            <option key={source.id} value={source.id}>{(source.kind === "account" ? "@" : "#") + source.name}</option>
          ))}
        </select>
        <select value={filter.type} onChange={(event) => setFilter({ ...filter, type: event.target.value })}>
          <option value="">All types</option>
          <option value="carousel">Carousels</option>
          <option value="image">Single images</option>
          <option value="video">Videos</option>
        </select>
        <select value={filter.days} onChange={(event) => setFilter({ ...filter, days: event.target.value })}>
          <option value="2">Last 2 days</option>
          <option value="7">Last 7 days</option>
          <option value="14">Last 14 days</option>
          <option value="30">Last 30 days</option>
        </select>
        <button className="primary" disabled={!!busy} onClick={fetchNow}>{busy === "fetch" ? "Fetching…" : "Refresh"}</button>
        <span className="small muted keys" title="Keyboard">Keys: J/K move · ←/→ image · P pick · S skip · O open</span>
      </div>
      {progress && (
        <div className="progress">
          <div className="bar-track"><div className="bar-fill" style={{ width: `${progress.total ? (progress.done / progress.total) * 100 : 3}%` }} /></div>
          <span className="small muted" data-tick={tick}>
            {progress.queued ? "Updating via Cloudflare queue: " : "Asking Instagram: "}
            {progress.done}/{progress.total || "?"} sources · {Math.max(0, Math.round((Date.now() - progress.startedAt) / 1000))} s.
            {progress.queued
              ? " Checking every 5 s (up to 60 s). You can keep working."
              : " 4 sources at a time; hashtags take a few seconds each at Meta. You can keep working."}
          </span>
        </div>
      )}
      {!posts ? (
        <p className="muted status-label">Loading…</p>
      ) : posts.length === 0 ? (
        <p className="muted">No posts. Press Refresh, or widen the filters.</p>
      ) : (
        <div className="grid">
          {visible.map((post, cardIndex) => {
            const source = sources.find((item) => item.id === post.sourceId);
            return (
              <TrendCard key={post.id} post={post} {...(source ? { source } : {})} busy={busy} focused={cardIndex === focus}
                index={imgIndex[post.id] ?? 0} onIndex={(nextIndex) => setImgIndex({ ...imgIndex, [post.id]: nextIndex })}
                onPick={() => pick(post)} onSkip={() => skip(post)} onFocus={() => setFocus(cardIndex)}
              />
            );
          })}
          {more === "loading" && Array.from({ length: 4 }, (_, skeletonIndex) => <div key={"sk" + skeletonIndex} className="card skeleton" />)}
        </div>
      )}
      <div ref={sentinel} className="more-row small muted">
        {!posts ? null
          : more === "loading" ? <><span className="spinner" /> Loading more from Instagram…</>
          : shown < posts.length ? null
          : more === "paused" && hasMore ? <button onClick={() => { emptyLoads.current = 0; loadMore(); }}>Load more from Instagram</button>
          : hasMore ? null
          : posts.length ? "That's everything Instagram gives for now. Fetch again later for new posts." : null}
      </div>
      <p className="muted small">Picked posts go to <LinkButton onClick={() => go("candidates")}>Studio</LinkButton>.</p>
    </section>
  );
}

function TrendCard({ post, source, busy, focused, index, onIndex, onPick, onSkip, onFocus }: {
  post: RankedPost; source?: Source; busy: string | null; focused: boolean; index: number; onIndex: (index: number) => void;
  onPick: () => void; onSkip: () => void; onFocus: () => void;
}) {
  const hot = post.boost >= 2;
  const multi = post.media.length > 1;
  return (
    <article id={"trend-" + post.id} className={"card" + (focused ? " focused" : "")} onMouseDown={onFocus}>
      <MediaViewer media={post.media} permalink={post.permalink} index={index} onIndex={onIndex} />
      <div className="card-body">
        <div className="row">
          {source?.kind === "account" && <span className="badge acct" title="From an account you follow: ranked higher">★</span>}
          {post.boost >= HOT && <span className="badge fire status-label" title={`Growing ${HOT}× faster than usual or more`}>🔥 Hot</span>}
          <span className={"badge " + (hot ? "hot" : "")}>{post.boost.toFixed(1)}× usual</span>
          <span className="badge">+{compact(Math.round(post.perHour))}/h</span>
          <span className="badge light">{post.mediaType === "CAROUSEL_ALBUM" ? `Carousel · ${post.media.length}` : post.productType === "REELS" ? "Reel" : post.mediaType.toLowerCase()}</span>
        </div>
        <div className="small muted meta-line">
          {[
            post.username ? "@" + post.username : source ? (source.kind === "account" ? "@" : "#") + source.name : "",
            ago(post.postedAt),
            post.likes === null ? "likes hidden" : `♥ ${compact(post.likes)}`,
            `💬 ${compact(post.comments)}`,
          ].filter(Boolean).join(" · ")}
        </div>
        <p className="caption" title={post.caption}>{post.caption.length > 160 ? post.caption.slice(0, 160).trimEnd() + "…" : post.caption}</p>
        <div className="row">
          <button className="primary grow" disabled={!!busy} onClick={onPick} title="The image on screen becomes the reference">
            {busy === post.id ? "…" : multi ? `Pick image ${index + 1}` : "Pick"}
          </button>
          <button disabled={!!busy} onClick={onSkip}>Skip</button>
          <a className="button icon" href={post.permalink} target="_blank" rel="noreferrer" aria-label="Open on Instagram" title="Open on Instagram (O)">↗</a>
        </div>
      </div>
    </article>
  );
}
