import "./studio.css";
import { CandidateStatus } from "@/shared/lib/candidate-status";
import { useEffect, useState } from "react";
import { api } from "@/shared/api/api";
import type { Publication } from "@/features/publishing";
import type { CandidateView } from "./api";
import { stageOf, Stage } from "@/features/studio/stage";
import type { TabProps } from "@/shared/types/tab";
import { StudioWindow } from "./StudioWindow";
import { StudioTile } from "./StudioTile";

export const FLOW_URL = "https://labs.google/fx/tools/flow";

const STAGES: [Stage | "all", string][] = [
  ["all", "All"], [Stage.PROMPT, "Needs prompt"], [Stage.IMAGES, "Waiting for Flow images"], [Stage.REVIEW, "To review"], [Stage.READY, "Ready to post"],
];

/** The step a post idea needs next. */
const idFromHash = () => location.hash.slice(1).split("/")[1] ?? null;

/** Studio: a grid of post ideas; a click opens one in a large window with its three steps. */
export function CandidatesTab({ notify, go, active, refresh, status }: TabProps) {
  const [items, setItems] = useState<CandidateView[] | null>(null);
  const [publications, setPublications] = useState<Publication[]>([]);
  const [filter, setFilter] = useState<Stage | "all">("all");
  const [openId, setOpenId] = useState<string | null>(idFromHash);
  const load = () =>
    api<{ candidates: CandidateView[]; publications: Publication[] }>("/api/studio")
      .then((data) => { setItems(data.candidates); setPublications(data.publications); })
      .catch((error) => notify(error.message, "error"));
  useEffect(() => {
    if (active) load();
  }, [active]);
  // The address holds the open post (#candidates/<id>): Back closes the window, a link reopens it.
  useEffect(() => {
    const onHashChange = () => setOpenId(idFromHash());
    addEventListener("hashchange", onHashChange);
    return () => removeEventListener("hashchange", onHashChange);
  }, []);
  const openPost = (id: string) => {
    location.hash = "candidates/" + id;
    setOpenId(id);
  };
  const switchPost = (id: string) => {
    history.replaceState(null, "", "#candidates/" + id); // moving between posts adds no Back steps
    setOpenId(id);
  };
  const closePost = () => {
    if (idFromHash()) history.back();
    setOpenId(null);
  };
  const reloadAll = async () => {
    await load();
    refresh();
  };

  const inPost = new Set(publications.flatMap((publication) => publication.resultIds));
  const openEntries = (items ?? []).filter((candidate) => candidate.status !== CandidateStatus.DISCARDED).map((candidate) => ({ candidate, stage: stageOf(candidate, inPost) }));
  const countByStage = (targetStage: Stage | "all") => (targetStage === "all" ? openEntries.filter((entry) => entry.stage !== Stage.POSTED).length : openEntries.filter((entry) => entry.stage === targetStage).length);
  const visibleCandidates = openEntries.filter((entry) => (filter === "all" ? entry.stage !== Stage.POSTED : entry.stage === filter));
  const currentEntry = openId ? openEntries.find((entry) => entry.candidate.id === openId) : null;
  // Prev / next move inside the list on screen (or all, when the open post is not in it).
  const navigationList = currentEntry && visibleCandidates.some((entry) => entry.candidate.id === currentEntry.candidate.id) ? visibleCandidates : openEntries;
  const currentIndex = currentEntry ? navigationList.findIndex((entry) => entry.candidate.id === currentEntry.candidate.id) : -1;
  const neighborId = (offset: number) => (navigationList.length > 1 && currentIndex >= 0 ? (navigationList[(currentIndex + offset + navigationList.length) % navigationList.length]?.candidate.id ?? null) : null);

  return (
    <section>
      <header className="bar">
        <h1>Studio</h1>
        <span className="muted">Click a post idea: ① write the prompt · ② make it in Google Flow and drop the images · ③ post the good ones.</span>
        <div className="grow" />
        <a className="button" href={FLOW_URL} target="_blank" rel="noreferrer">Open Google Flow</a>
      </header>
      <div className="chips filters" role="tablist">
        {STAGES.map(([stageKey, label]) => (
          <button key={stageKey} type="button" role="tab" aria-selected={filter === stageKey} className={"chip action" + (filter === stageKey ? " on" : "")} onClick={() => setFilter(stageKey)}>
            {stageKey === "all" ? label : <span className="status-label">{label}</span>} <b>{countByStage(stageKey)}</b>
          </button>
        ))}
        {countByStage(Stage.POSTED) > 0 && (
          <button type="button" className={"chip action status-label" + (filter === Stage.POSTED ? " on" : "")} onClick={() => setFilter(Stage.POSTED)}>In a post <b>{countByStage(Stage.POSTED)}</b></button>
        )}
      </div>
      {!items ? <p className="muted status-label">Loading…</p> : visibleCandidates.length === 0 ? (
        <p className="muted">{filter === "all" ? <>Nothing here. <button className="link" onClick={() => go("trends")}>Pick a post in Trends</button>.</> : "Nothing in this step."}</p>
      ) : (
        <div className="grid studio-grid">
          {visibleCandidates.map(({ candidate, stage }) => (
            <StudioTile key={candidate.id} c={candidate} stage={stage} onOpen={() => openPost(candidate.id)} onDiscard={() => {
              if (!confirm("Discard this post idea and return the Instagram post to Trends?")) return;
              api(`/api/candidates/${candidate.id}/discard`, { method: "POST" })
                .then(async () => { await reloadAll(); notify("Returned to Trends"); })
                .catch((error) => notify(error.message, "error"));
            }} />
          ))}
        </div>
      )}
      {currentEntry && (
        <StudioWindow key={currentEntry.candidate.id} c={currentEntry.candidate} stage={currentEntry.stage} inPost={inPost} notify={notify} go={go}
          autoPublish={!!status?.autoPublish} watermarkEnabled={status?.features?.watermarkGeneralTab === true}
          position={`${currentIndex + 1}/${navigationList.length}`} onPrev={neighborId(-1) ? () => switchPost(neighborId(-1)!) : null}
          onNext={neighborId(1) ? () => switchPost(neighborId(1)!) : null} onClose={closePost} onChanged={reloadAll} />
      )}
    </section>
  );
}

