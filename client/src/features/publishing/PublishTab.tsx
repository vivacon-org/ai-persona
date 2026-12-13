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
  const [publications, setPublications] = useState<Publication[] | null>(null);
  const [metrics, setMetrics] = useState<MetricsRow[]>([]);
  const [view, setView] = useState<View | null>(() => (location.hash.slice(1) === "history" ? PublicationStatus.PUBLISHED : null));
  const [editing, setEditing] = useState<Publication | null>(null);
  const [picking, setPicking] = useState(false);
  const [busy, run] = useBusy();

  const load = async () => {
    const { results: loadedResults, publications: loadedPublications, insights: loadedMetrics } = await api<{ results: FlowResult[]; publications: Publication[]; insights: MetricsRow[] }>("/api/posts/view");
    setResults(loadedResults.filter((result) => result.status === ResultStatus.GOOD));
    setPublications(loadedPublications);
    setMetrics(loadedMetrics);
    // First open: show what needs you (failed first).
    const preferred: View[] = [PublicationStatus.FAILED, PublicationStatus.DRAFT, PublicationStatus.SCHEDULED];
    setView((currentView) => currentView ?? preferred.find((candidateStatus) => loadedPublications.some((publication) => publication.status === candidateStatus)) ?? PublicationStatus.PUBLISHED);
  };
  useEffect(() => {
    if (active) load().catch((error) => notify(error.message, "error"));
  }, [active]);
  const reloadAll = async () => {
    await load();
    refresh();
  };

  const allPublications = publications ?? [];
  const usedResultIds = new Set(allPublications.filter((publication) => publication.status === PublicationStatus.PUBLISHED).flatMap((publication) => publication.resultIds));
  const readyResults = results.filter((result) => !usedResultIds.has(result.id));
  const fileOf = (resultId: string) => results.find((result) => result.id === resultId)?.file;
  const countByView = (targetView: View) => allPublications.filter((publication) => publication.status === targetView || (targetView === PublicationStatus.SCHEDULED && publication.status === PublicationStatus.PUBLISHING)).length;
  const filteredPublications = allPublications
    .filter((publication) => publication.status === view || (view === PublicationStatus.SCHEDULED && publication.status === PublicationStatus.PUBLISHING))
    .sort((first, second) => view === PublicationStatus.PUBLISHED ? (second.publishedAt ?? 0) - (first.publishedAt ?? 0) || first.id.localeCompare(second.id)
      : view === PublicationStatus.SCHEDULED ? (first.scheduledAt ?? 0) - (second.scheduledAt ?? 0) || first.id.localeCompare(second.id)
      : second.updatedAt - first.updatedAt || first.id.localeCompare(second.id));
  const latest = (publicationId: string) => metrics.filter((metric) => metric.publicationId === publicationId).at(-1);

  return (
    <section>
      <header className="bar">
        <h1>Posts</h1>
        <span className="muted">
          {status?.autoPublish ? "Auto-publishing is on." : "Auto-publishing turns on after the move to Cloudflare. For now: Manual (copy, post by hand, mark as posted)."}
        </span>
        <div className="grow" />
        <button className="primary" disabled={!readyResults.length} title={readyResults.length ? "Build a post from good images of any post idea" : "No good images yet"}
          onClick={() => setPicking(true)}>+ New post</button>
      </header>
      <div className="chips filters" role="tablist">
        {VIEWS.map(([viewKey, label]) => (
          <button key={viewKey} type="button" role="tab" aria-selected={view === viewKey} className={"chip action status-label" + (view === viewKey ? " on" : "") + (viewKey === PublicationStatus.FAILED && countByView(viewKey) ? " alert" : "")}
            onClick={() => setView(viewKey)}>{label} <b>{countByView(viewKey)}</b></button>
        ))}
      </div>
      {!publications ? <p className="muted status-label">Loading…</p> : view === PublicationStatus.PUBLISHED ? (
        <Published list={filteredPublications} fileOf={fileOf} latest={latest} metrics={metrics} busy={busy} onCollect={() => run("collect", async () => {
          const collected = await api<{ read: number }>("/api/insights/collect", { method: "POST" });
          await load();
          notify(collected.read ? `Read insights of ${collected.read} post(s)` : "No post is due for a new reading yet");
        }, (message) => notify(message, "error"))} onDiscard={(publication) => {
          if (!confirm("Discard this published record and return its images to Studio? (Does not delete from Instagram/Facebook.)")) return;
          run("del-" + publication.id, async () => {
            await api(`/api/publications/${publication.id}`, { method: "DELETE" });
            await reloadAll();
            notify("Returned images to Studio");
          }, (message) => notify(message, "error"));
        }} />
      ) : filteredPublications.length === 0 ? (
        <p className="muted">
          {view === PublicationStatus.DRAFT ? <>No drafts. Start one from <LinkButton onClick={() => go("candidates")}>Studio</LinkButton> (step ③) or with + New post.</> : view === PublicationStatus.SCHEDULED ? "Nothing scheduled." : "No failed posts."}
        </p>
      ) : (
        <div className="list">
          {filteredPublications.map((publication) => (
            <div key={publication.id} role="button" tabIndex={0} className="list-row" onClick={() => setEditing(publication)}
              onKeyDown={(event) => (event.key === "Enter" || event.key === " ") && (event.preventDefault(), setEditing(publication))}>
              <div className="mini">{publication.resultIds.slice(0, 4).map((resultId) => fileOf(resultId) && <ResultMedia key={resultId} file={fileOf(resultId)!} />)}</div>
              <div className="grow">
                <div>{publication.caption.slice(0, 90) || <span className="muted">No caption yet</span>}</div>
                <div className="small muted">{publication.platforms.join(" + ")} · {publication.resultIds.length} image(s)</div>
                {publication.status === PublicationStatus.FAILED && <div className="small error-text">{publication.results.filter((result) => !result.ok).map((result) => `${result.platform}: ${result.error}`).join("; ")}</div>}
              </div>
              <span className={"badge " + publication.status}>
                <span className="status-label">{publication.status}</span>
                {publication.status === PublicationStatus.SCHEDULED && publication.scheduledAt ? new Date(publication.scheduledAt).toLocaleString() : null}
              </span>
              {(publication.status === PublicationStatus.DRAFT || publication.status === PublicationStatus.FAILED) && (
                <button type="button" className="danger quiet" disabled={!!busy} onClick={(event) => {
                  event.stopPropagation();
                  if (!confirm("Discard this post and return its images to Studio?")) return;
                  run("del-" + publication.id, async () => {
                    await api(`/api/publications/${publication.id}`, { method: "DELETE" });
                    await reloadAll();
                    notify("Returned images to Studio");
                  }, (message) => notify(message, "error"));
                }}>Discard</button>
              )}
              <span className="small muted">{publication.status === PublicationStatus.SCHEDULED ? "Open" : "Edit"} →</span>
            </div>
          ))}
        </div>
      )}
      {picking && (
        <NewPostPicker ready={readyResults} onClose={() => setPicking(false)} onCreate={(resultIds) => run("create", async () => {
          const createdPublication = await api<Publication>("/api/publications", { json: { resultIds } });
          setPicking(false);
          await reloadAll();
          setView(PublicationStatus.DRAFT);
          setEditing(createdPublication);
        }, (message) => notify(message, "error"))} />
      )}
      {editing && (
        <PostModal pub={editing} results={results} ready={readyResults} autoPublish={!!status?.autoPublish} notify={notify} bestHours={bestHoursOf(allPublications, metrics)}
          onClose={async (changed) => {
            setEditing(null);
            if (changed) await reloadAll();
          }} />
      )}
    </section>
  );
}


