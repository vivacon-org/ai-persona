import { useEffect, useState } from "react";
import { api, type FlowResult, type MetricsRow, type Publication } from "../api";
import { LinkButton, ResultMedia, useBusy } from "../components";
import type { TabProps } from "../App";
import { PostModal } from "./posts/PostModal";
import { bestHoursOf } from "../insights";
import { NewPostPicker } from "./posts/NewPostPicker";
import { Published } from "./posts/Published";

type View = "draft" | "scheduled" | "failed" | "published";
const VIEWS: [View, string][] = [["draft", "Drafts"], ["scheduled", "Scheduled"], ["failed", "Failed"], ["published", "Published"]];

/** Posts: every post from draft to published (with insights) in one place. */
export function PublishTab({ notify, status, go, active, refresh }: TabProps) {
  const [results, setResults] = useState<FlowResult[]>([]);
  const [pubs, setPubs] = useState<Publication[] | null>(null);
  const [metrics, setMetrics] = useState<MetricsRow[]>([]);
  const [view, setView] = useState<View | null>(() => (location.hash.slice(1) === "history" ? "published" : null));
  const [editing, setEditing] = useState<Publication | null>(null);
  const [picking, setPicking] = useState(false);
  const [busy, run] = useBusy();

  const load = async () => {
    const { results: r, publications: p, insights: m } = await api<{ results: FlowResult[]; publications: Publication[]; insights: MetricsRow[] }>("/api/posts/view");
    setResults(r.filter((x) => x.status === "good"));
    setPubs(p);
    setMetrics(m);
    // First open: show what needs you (failed first).
    setView((v) => v ?? (["failed", "draft", "scheduled"] as View[]).find((s) => p.some((x) => x.status === s)) ?? "published");
  };
  useEffect(() => {
    if (active) load().catch((e) => notify(e.message, "error"));
  }, [active]);
  const after = async () => {
    await load();
    refresh();
  };

  const all = pubs ?? [];
  const used = new Set(all.filter((p) => p.status === "published").flatMap((p) => p.resultIds));
  const ready = results.filter((r) => !used.has(r.id));
  const fileOf = (id: string) => results.find((r) => r.id === id)?.file;
  const count = (v: View) => all.filter((p) => p.status === v || (v === "scheduled" && p.status === "publishing")).length;
  const list = all
    .filter((p) => p.status === view || (view === "scheduled" && p.status === "publishing"))
    .sort((a, b) => view === "published" ? (b.publishedAt ?? 0) - (a.publishedAt ?? 0) || a.id.localeCompare(b.id)
      : view === "scheduled" ? (a.scheduledAt ?? 0) - (b.scheduledAt ?? 0) || a.id.localeCompare(b.id)
      : b.updatedAt - a.updatedAt || a.id.localeCompare(b.id));
  const latest = (id: string) => metrics.filter((m) => m.publicationId === id).at(-1);

  return (
    <section>
      <header className="bar">
        <h1>Posts</h1>
        <span className="muted">
          {status?.autoPublish ? "Auto-publishing is on." : "Auto-publishing turns on after the move to Cloudflare. For now: Manual (copy, post by hand, mark as posted)."}
        </span>
        <div className="grow" />
        <button className="primary" disabled={!ready.length} title={ready.length ? "Build a post from good images of any post idea" : "No good images yet"}
          onClick={() => setPicking(true)}>+ New post</button>
      </header>
      <div className="chips filters" role="tablist">
        {VIEWS.map(([v, label]) => (
          <button key={v} type="button" role="tab" aria-selected={view === v} className={"chip action" + (view === v ? " on" : "") + (v === "failed" && count(v) ? " alert" : "")}
            onClick={() => setView(v)}>{label} <b>{count(v)}</b></button>
        ))}
      </div>
      {!pubs ? <p className="muted">Loading…</p> : view === "published" ? (
        <Published list={list} fileOf={fileOf} latest={latest} metrics={metrics} busy={busy} onCollect={() => run("collect", async () => {
          const r = await api<{ read: number }>("/api/insights/collect", { method: "POST" });
          await load();
          notify(r.read ? `Read insights of ${r.read} post(s)` : "No post is due for a new reading yet");
        }, (m) => notify(m, "error"))} onDiscard={(p) => {
          if (!confirm("Discard this published record and return its images to Studio? (Does not delete from Instagram/Facebook.)")) return;
          run("del-" + p.id, async () => {
            await api(`/api/publications/${p.id}`, { method: "DELETE" });
            await after();
            notify("Returned images to Studio");
          }, (m) => notify(m, "error"));
        }} />
      ) : list.length === 0 ? (
        <p className="muted">
          {view === "draft" ? <>No drafts. Start one from <LinkButton onClick={() => go("candidates")}>Studio</LinkButton> (step ③) or with + New post.</> : view === "scheduled" ? "Nothing scheduled." : "No failed posts."}
        </p>
      ) : (
        <div className="list">
          {list.map((p) => (
            <div key={p.id} role="button" tabIndex={0} className="list-row" onClick={() => setEditing(p)}
              onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && (e.preventDefault(), setEditing(p))}>
              <div className="mini">{p.resultIds.slice(0, 4).map((id) => fileOf(id) && <ResultMedia key={id} file={fileOf(id)!} />)}</div>
              <div className="grow">
                <div>{p.caption.slice(0, 90) || <span className="muted">No caption yet</span>}</div>
                <div className="small muted">{p.platforms.join(" + ")} · {p.resultIds.length} image(s)</div>
                {p.status === "failed" && <div className="small error-text">{p.results.filter((r) => !r.ok).map((r) => `${r.platform}: ${r.error}`).join("; ")}</div>}
              </div>
              <span className={"badge " + p.status}>
                {p.status === "scheduled" && p.scheduledAt ? `Scheduled ${new Date(p.scheduledAt).toLocaleString()}` : p.status}
              </span>
              {(p.status === "draft" || p.status === "failed") && (
                <button type="button" className="danger quiet" disabled={!!busy} onClick={(e) => {
                  e.stopPropagation();
                  if (!confirm("Discard this post and return its images to Studio?")) return;
                  run("del-" + p.id, async () => {
                    await api(`/api/publications/${p.id}`, { method: "DELETE" });
                    await after();
                    notify("Returned images to Studio");
                  }, (m) => notify(m, "error"));
                }}>Discard</button>
              )}
              <span className="small muted">{p.status === "scheduled" ? "Open" : "Edit"} →</span>
            </div>
          ))}
        </div>
      )}
      {picking && (
        <NewPostPicker ready={ready} onClose={() => setPicking(false)} onCreate={(ids) => run("create", async () => {
          const p = await api<Publication>("/api/publications", { json: { resultIds: ids } });
          setPicking(false);
          await after();
          setView("draft");
          setEditing(p);
        }, (m) => notify(m, "error"))} />
      )}
      {editing && (
        <PostModal pub={editing} results={results} ready={ready} autoPublish={!!status?.autoPublish} notify={notify} bestHours={bestHoursOf(all, metrics)}
          onClose={async (changed) => {
            setEditing(null);
            if (changed) await after();
          }} />
      )}
    </section>
  );
}


