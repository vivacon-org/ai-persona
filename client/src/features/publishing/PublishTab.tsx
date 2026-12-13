import "./publishing.css";
import { PublicationStatus } from "@/shared/lib/publication-status";
import { ResultStatus } from "@/shared/lib/result-status";
import { useEffect, useState } from "react";
import { api } from "@/shared/api/api";
import type { FlowResult } from "@/features/studio";
import type { MetricsRow, Publication } from "./api";
import { LinkButton, ResultMedia, useBusy } from "@/shared/components/components";
import type { TabProps } from "@/shared/types/tab";
import { PostModal } from "./PostModal";
import { bestHoursOf } from "@/features/publishing/insights";
import { NewPostPicker } from "./NewPostPicker";
import { Published } from "./Published";

type View = Exclude<PublicationStatus, PublicationStatus.PUBLISHING>;
const VIEWS: [View, string][] = [[PublicationStatus.DRAFT, "Drafts"], [PublicationStatus.SCHEDULED, "Scheduled"], [PublicationStatus.FAILED, "Failed"], [PublicationStatus.PUBLISHED, "Published"]];

/** Posts: every post from draft to published (with insights) in one place. */
export function PublishTab({ notify, status, go, active, refresh }: TabProps) {
  const [results, setResults] = useState<FlowResult[]>([]);
  const [pubs, setPubs] = useState<Publication[] | null>(null);
  const [metrics, setMetrics] = useState<MetricsRow[]>([]);
  const [view, setView] = useState<View | null>(() => (location.hash.slice(1) === "history" ? PublicationStatus.PUBLISHED : null));
  const [editing, setEditing] = useState<Publication | null>(null);
  const [picking, setPicking] = useState(false);
  const [busy, run] = useBusy();

  const load = async () => {
    const { results: r, publications: p, insights: m } = await api<{ results: FlowResult[]; publications: Publication[]; insights: MetricsRow[] }>("/api/posts/view");
    setResults(r.filter((x) => x.status === ResultStatus.GOOD));
    setPubs(p);
    setMetrics(m);
    // First open: show what needs you (failed first).
    const preferred: View[] = [PublicationStatus.FAILED, PublicationStatus.DRAFT, PublicationStatus.SCHEDULED];
    setView((v) => v ?? preferred.find((s) => p.some((x) => x.status === s)) ?? PublicationStatus.PUBLISHED);
  };
  useEffect(() => {
    if (active) load().catch((e) => notify(e.message, "error"));
  }, [active]);
  const after = async () => {
    await load();
    refresh();
  };

  const all = pubs ?? [];
  const used = new Set(all.filter((p) => p.status === PublicationStatus.PUBLISHED).flatMap((p) => p.resultIds));
  const ready = results.filter((r) => !used.has(r.id));
  const fileOf = (id: string) => results.find((r) => r.id === id)?.file;
  const count = (v: View) => all.filter((p) => p.status === v || (v === PublicationStatus.SCHEDULED && p.status === PublicationStatus.PUBLISHING)).length;
  const list = all
    .filter((p) => p.status === view || (view === PublicationStatus.SCHEDULED && p.status === PublicationStatus.PUBLISHING))
    .sort((a, b) => view === PublicationStatus.PUBLISHED ? (b.publishedAt ?? 0) - (a.publishedAt ?? 0) || a.id.localeCompare(b.id)
      : view === PublicationStatus.SCHEDULED ? (a.scheduledAt ?? 0) - (b.scheduledAt ?? 0) || a.id.localeCompare(b.id)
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
          <button key={v} type="button" role="tab" aria-selected={view === v} className={"chip action status-label" + (view === v ? " on" : "") + (v === PublicationStatus.FAILED && count(v) ? " alert" : "")}
            onClick={() => setView(v)}>{label} <b>{count(v)}</b></button>
        ))}
      </div>
      {!pubs ? <p className="muted status-label">Loading…</p> : view === PublicationStatus.PUBLISHED ? (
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
          {view === PublicationStatus.DRAFT ? <>No drafts. Start one from <LinkButton onClick={() => go("candidates")}>Studio</LinkButton> (step ③) or with + New post.</> : view === PublicationStatus.SCHEDULED ? "Nothing scheduled." : "No failed posts."}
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
                {p.status === PublicationStatus.FAILED && <div className="small error-text">{p.results.filter((r) => !r.ok).map((r) => `${r.platform}: ${r.error}`).join("; ")}</div>}
              </div>
              <span className={"badge " + p.status}>
                <span className="status-label">{p.status}</span>
                {p.status === PublicationStatus.SCHEDULED && p.scheduledAt ? new Date(p.scheduledAt).toLocaleString() : null}
              </span>
              {(p.status === PublicationStatus.DRAFT || p.status === PublicationStatus.FAILED) && (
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
              <span className="small muted">{p.status === PublicationStatus.SCHEDULED ? "Open" : "Edit"} →</span>
            </div>
          ))}
        </div>
      )}
      {picking && (
        <NewPostPicker ready={ready} onClose={() => setPicking(false)} onCreate={(ids) => run("create", async () => {
          const p = await api<Publication>("/api/publications", { json: { resultIds: ids } });
          setPicking(false);
          await after();
          setView(PublicationStatus.DRAFT);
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


