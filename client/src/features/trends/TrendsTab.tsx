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
      .then((v) => { setSources(v.sources); setPosts(v.trends); })
      .catch((e) => notify(e.message, "error"));
  const load = () => loadView();
  useEffect(() => {
    if (!active) return;
    setShown(STEP);
    setMore("idle");
    emptyLoads.current = 0;
    loadView();
  }, [filter]);

  const hasMore = filter.source.startsWith("kind:")
    ? sources.some((s) => s.active && s.nextCursor && s.kind === filter.source.slice(5))
    : filter.source
    ? !!sources.find((s) => s.id === filter.source)?.nextCursor
    : sources.some((s) => s.active && s.nextCursor);

  // Next page from Instagram. Cards already on screen keep their place; new ones are added below.
  const loadMore = async () => {
    setMore("loading");
    try {
      const r = await api<{ newPosts: number; hasMore: boolean }>("/api/trends/more", { json: { source: filter.source } });
      const { trends: fresh, sources: srcs } = await api<{ sources: Source[]; trends: RankedPost[] }>(`/api/trends/view?${new URLSearchParams(filter)}`);
      setPosts((prev) => {
        const byId = new Map(fresh.map((p) => [p.id, p]));
        const kept = (prev ?? []).filter((p) => byId.has(p.id)).map((p) => byId.get(p.id)!);
        const keptIds = new Set(kept.map((p) => p.id));
        setShown((s) => Math.max(s, kept.length + STEP));
        return [...kept, ...fresh.filter((p) => !keptIds.has(p.id))];
      });
      setSources(srcs);
      emptyLoads.current = r.newPosts ? 0 : emptyLoads.current + 1;
      setMore(emptyLoads.current >= 3 ? "paused" : "idle"); // stop auto-loading after 3 empty pages
    } catch (e) {
      notify((e as Error).message, "error");
      setMore("paused");
    }
  };

  // Infinite scroll: when the bottom comes near, show more cards; when all are shown, ask Instagram for more.
  const [atBottom, setAtBottom] = useState(false);
  const sentinel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = sentinel.current;
    if (!el) return;
    const io = new IntersectionObserver(([e]) => setAtBottom(Boolean(e?.isIntersecting)), { rootMargin: "800px 0px" });
    io.observe(el);
    return () => io.disconnect();
  }, [posts !== null]);
  useEffect(() => {
    if (!atBottom || !posts || more !== "idle" || busy === "fetch") return;
    if (shown < posts.length) setShown((s) => s + STEP);
    else if (hasMore) loadMore();
  }, [atBottom, posts, shown, more, hasMore, busy]);
  const pendingWatch = useRef(false);
  useEffect(() => {
    if (!active) return;
    let cancelled = false;
    api<{ sources: Source[]; trends: RankedPost[] }>(`/api/trends/view?${new URLSearchParams(filter)}`).then(async ({ sources: srcs, trends }) => {
      if (cancelled) return;
      setSources(srcs);
      const specific = filter.source && !filter.source.startsWith("kind:");
      if (specific && !srcs.some((s) => s.id === filter.source && s.active)) {
        setFilter((f) => ({ ...f, source: "" }));
      } else {
        setPosts(trends);
      }
      // If a newly added source hasn't finished its background fetch yet, poll briefly until its posts arrive.
      const pending = srcs.filter((s) => s.active && s.lastFetchedAt === null && !s.lastError).map((s) => s.id);
      if (!pending.length || pendingWatch.current || busy === "fetch") return;
      pendingWatch.current = true;
      const startedAt = Date.now();
      let seen = 0;
      setProgress({ running: true, done: 0, total: pending.length, startedAt, queued: true, summary: null });
      try {
        for (let attempt = 0; attempt < 12 && !cancelled; attempt++) {
          await new Promise((r) => setTimeout(r, 2500));
          if (cancelled) break;
          const fresh = await api<Source[]>("/api/sources");
          if (cancelled) break;
          setSources(fresh);
          const done = pending.filter((id) => {
            const s = fresh.find((x) => x.id === id);
            return !s || s.lastFetchedAt !== null || !!s.lastError;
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
    }).catch((e) => !cancelled && notify(e.message, "error"));
    return () => { cancelled = true; };
  }, [active]);

  const lastFetch = Math.max(0, ...sources.map((s) => s.lastFetchedAt ?? 0));
  const [progress, setProgress] = useState<FetchProgress | null>(null);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (!progress?.running) return;
    const t = setInterval(() => setTick((n) => n + 1), 1000);
    return () => clearInterval(t);
  }, [progress?.running]);

  // Follows a running fetch on Node (started here, by the timer, or in another tab).
  const follow = async () => {
    let seen = -1;
    for (let attempt = 0; attempt < 120; attempt++) {
      const p = await api<FetchProgress>("/api/trends/progress");
      setProgress(p.running ? p : null);
      if (p.done !== seen) {
        seen = p.done;
        load();
      }
      if (!p.running) {
        if (p.summary) {
          const s = p.summary;
          notify(`${s.posts} posts, ${s.newPosts} new${s.errors.length ? `, ${s.errors.length} sources failed (see Settings)` : ""}`, s.errors.length ? "error" : "ok");
        }
        setSources(await api<Source[]>("/api/sources"));
        return;
      }
      await new Promise((r) => setTimeout(r, 1500));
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
      await new Promise((r) => setTimeout(r, 5000));
      const srcs = await api<Source[]>("/api/sources");
      setSources(srcs);
      const updated = srcs.filter((s) => s.active && (s.lastFetchedAt ?? 0) >= startedAt);
      const done = Math.min(total, updated.length);
      setProgress({ running: true, done, total, startedAt, queued: true, summary: null });
      if (done !== seen) {
        seen = done;
        load();
      }
      if (done >= total) {
        setProgress(null);
        const failed = updated.filter((s) => s.lastError).length;
        notify(`Updated ${done} source(s)${failed ? `, ${failed} failed (see Settings)` : ""}`, failed ? "error" : "ok");
        return;
      }
    }
    setProgress(null);
    await load();
    notify(`Still updating in the background (${seen}/${total} done). Click Refresh again in a moment.`);
  };

  useEffect(() => {
    api<FetchProgress>("/api/trends/progress").then((p) => {
      if (p.running) run("fetch", follow, (m) => notify(m, "error"));
    }).catch(() => {});
  }, []);
  const fetchNow = () =>
    run("fetch", async () => {
      const r = await api<{ started?: boolean; queued?: number; skipped?: boolean }>("/api/trends/fetch", { json: {} });
      if (r.skipped) {
        const [srcs] = await Promise.all([api<Source[]>("/api/sources"), load()]);
        setSources(srcs);
        const newest = Math.max(0, ...srcs.filter((s) => s.active).map((s) => s.lastFetchedAt ?? 0));
        const waitMin = newest ? Math.max(1, Math.ceil((newest + 15 * 60_000 - Date.now()) / 60_000)) : 15;
        return notify(newest
          ? `Everything was checked ${ago(newest)}. Next refresh in ~${waitMin} min.`
          : "No active sources to fetch. Add or resume one in Settings.");
      }
      if (r.queued !== undefined) return followQueued(r.queued);
      await follow();
    }, (m) => notify(m, "error"));

  const pick = (p: RankedPost) => {
    const i = imgIndex[p.id] ?? 0;
    run(p.id, async () => {
      await api(`/api/trends/${p.id}/pick`, { json: { mediaIndex: i } });
      setPosts((all) => all?.filter((x) => x.id !== p.id) ?? null);
      refresh();
      notify(p.media.length > 1 ? `Image ${i + 1} moved to Studio` : "Moved to Studio", "ok", { label: "Open", run: () => go("candidates") });
    }, (m) => notify(m, "error"));
  };
  const skip = (p: RankedPost) =>
    run(p.id, async () => {
      await api(`/api/trends/${p.id}/skip`, { method: "POST" });
      setPosts((all) => all?.filter((x) => x.id !== p.id) ?? null);
      notify("Skipped", "ok", {
        label: "Undo",
        run: () => api(`/api/trends/${p.id}/unskip`, { method: "POST" }).then(load).catch((e) => notify(e.message, "error")),
      });
    }, (m) => notify(m, "error"));

  // Keyboard triage: J / K next / previous card, ← → image, P pick, S skip, O open on Instagram.
  const visible = posts?.slice(0, shown) ?? [];
  useEffect(() => {
    if (!active) return;
    const key = (e: KeyboardEvent) => {
      if (typing(e) || e.metaKey || e.ctrlKey || e.altKey || document.querySelector(".modal")) return;
      const k = e.key.toLowerCase();
      const cur = visible[focus];
      if (k === "j" || k === "k") {
        const n = Math.max(0, Math.min(visible.length - 1, focus + (k === "j" ? 1 : -1)));
        setFocus(n);
        document.getElementById("trend-" + visible[n]?.id)?.scrollIntoView({ block: "center", behavior: "smooth" });
      } else if (!cur) return;
      else if (k === "arrowright" || k === "arrowleft") {
        const len = cur.media.length;
        const i = imgIndex[cur.id] ?? 0;
        setImgIndex({ ...imgIndex, [cur.id]: (i + (k === "arrowright" ? 1 : len - 1)) % len });
      } else if (k === "p" && !busy) pick(cur);
      else if (k === "s" && !busy) skip(cur);
      else if (k === "o") open(cur.permalink, "_blank", "noreferrer");
      else return;
      e.preventDefault();
    };
    addEventListener("keydown", key);
    return () => removeEventListener("keydown", key);
  }, [active, visible, focus, imgIndex, busy]);

  return (
    <section>
      <header className="bar">
        <h1>Trends</h1>
        <span className="muted">Ranked by growth per hour compared with each source's usual. Last fetch: {lastFetch ? ago(lastFetch) : "never"}</span>
        <div className="grow" />
      </header>
      <div className="bar filters">
        <select value={filter.source} onChange={(e) => setFilter({ ...filter, source: e.target.value })}>
          <option value="">All sources</option>
          <option value="kind:account">All accounts</option>
          <option value="kind:hashtag">All hashtags</option>
          {sources.map((s) => (
            <option key={s.id} value={s.id}>{(s.kind === "account" ? "@" : "#") + s.name}</option>
          ))}
        </select>
        <select value={filter.type} onChange={(e) => setFilter({ ...filter, type: e.target.value })}>
          <option value="">All types</option>
          <option value="carousel">Carousels</option>
          <option value="image">Single images</option>
          <option value="video">Videos</option>
        </select>
        <select value={filter.days} onChange={(e) => setFilter({ ...filter, days: e.target.value })}>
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
          {visible.map((p, n) => {
            const src = sources.find((s) => s.id === p.sourceId);
            return (
              <TrendCard key={p.id} post={p} {...(src ? { source: src } : {})} busy={busy} focused={n === focus}
                index={imgIndex[p.id] ?? 0} onIndex={(i) => setImgIndex({ ...imgIndex, [p.id]: i })}
                onPick={() => pick(p)} onSkip={() => skip(p)} onFocus={() => setFocus(n)}
              />
            );
          })}
          {more === "loading" && Array.from({ length: 4 }, (_, i) => <div key={"sk" + i} className="card skeleton" />)}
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
  post: RankedPost; source?: Source; busy: string | null; focused: boolean; index: number; onIndex: (i: number) => void;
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
