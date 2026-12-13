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
  const [pubs, setPubs] = useState<Publication[]>([]);
  const [filter, setFilter] = useState<Stage | "all">("all");
  const [openId, setOpenId] = useState<string | null>(idFromHash);
  const load = () =>
    api<{ candidates: CandidateView[]; publications: Publication[] }>("/api/studio")
      .then((d) => { setItems(d.candidates); setPubs(d.publications); })
      .catch((e) => notify(e.message, "error"));
  useEffect(() => {
    if (active) load();
  }, [active]);
  // The address holds the open post (#candidates/<id>): Back closes the window, a link reopens it.
  useEffect(() => {
    const on = () => setOpenId(idFromHash());
    addEventListener("hashchange", on);
    return () => removeEventListener("hashchange", on);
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
  const after = async () => {
    await load();
    refresh();
  };

  const inPost = new Set(pubs.flatMap((p) => p.resultIds));
  const open = (items ?? []).filter((c) => c.status !== CandidateStatus.DISCARDED).map((c) => ({ c, stage: stageOf(c, inPost) }));
  const count = (s: Stage | "all") => (s === "all" ? open.filter((x) => x.stage !== Stage.POSTED).length : open.filter((x) => x.stage === s).length);
  const shown = open.filter((x) => (filter === "all" ? x.stage !== Stage.POSTED : x.stage === filter));
  const current = openId ? open.find((x) => x.c.id === openId) : null;
  // Prev / next move inside the list on screen (or all, when the open post is not in it).
  const ring = current && shown.some((x) => x.c.id === current.c.id) ? shown : open;
  const at = current ? ring.findIndex((x) => x.c.id === current.c.id) : -1;
  const neighbour = (d: number) => (ring.length > 1 && at >= 0 ? (ring[(at + d + ring.length) % ring.length]?.c.id ?? null) : null);

  return (
    <section>
      <header className="bar">
        <h1>Studio</h1>
        <span className="muted">Click a post idea: ① write the prompt · ② make it in Google Flow and drop the images · ③ post the good ones.</span>
        <div className="grow" />
        <a className="button" href={FLOW_URL} target="_blank" rel="noreferrer">Open Google Flow</a>
      </header>
      <div className="chips filters" role="tablist">
        {STAGES.map(([s, label]) => (
          <button key={s} type="button" role="tab" aria-selected={filter === s} className={"chip action" + (filter === s ? " on" : "")} onClick={() => setFilter(s)}>
            {s === "all" ? label : <span className="status-label">{label}</span>} <b>{count(s)}</b>
          </button>
        ))}
        {count(Stage.POSTED) > 0 && (
          <button type="button" className={"chip action status-label" + (filter === Stage.POSTED ? " on" : "")} onClick={() => setFilter(Stage.POSTED)}>In a post <b>{count(Stage.POSTED)}</b></button>
        )}
      </div>
      {!items ? <p className="muted status-label">Loading…</p> : shown.length === 0 ? (
        <p className="muted">{filter === "all" ? <>Nothing here. <button className="link" onClick={() => go("trends")}>Pick a post in Trends</button>.</> : "Nothing in this step."}</p>
      ) : (
        <div className="grid studio-grid">
          {shown.map(({ c, stage }) => (
            <StudioTile key={c.id} c={c} stage={stage} onOpen={() => openPost(c.id)} onDiscard={() => {
              if (!confirm("Discard this post idea and return the Instagram post to Trends?")) return;
              api(`/api/candidates/${c.id}/discard`, { method: "POST" })
                .then(async () => { await after(); notify("Returned to Trends"); })
                .catch((e) => notify(e.message, "error"));
            }} />
          ))}
        </div>
      )}
      {current && (
        <StudioWindow key={current.c.id} c={current.c} stage={current.stage} inPost={inPost} notify={notify} go={go}
          autoPublish={!!status?.autoPublish} watermarkEnabled={status?.features?.watermarkGeneralTab === true}
          position={`${at + 1}/${ring.length}`} onPrev={neighbour(-1) ? () => switchPost(neighbour(-1)!) : null}
          onNext={neighbour(1) ? () => switchPost(neighbour(1)!) : null} onClose={closePost} onChanged={after} />
      )}
    </section>
  );
}

