import { type TranslationKey, I18N_KEYS, tr } from "@/shared/i18n";
import { FLOW_URL } from "../utils/flow-url";
import { useStudio } from "../api/use-studio";
import type { State, TabProps } from "@/shared/types";
import "@/features/studio/styles/studio.scss";
import { CandidateStatus } from "@/shared/enums";
import { useEffect, useState } from "react";
import { api } from "@/shared/api";
import type { Publication } from "@/features/publishing";
import type { CandidateView } from "../types";
import { stageOf, Stage } from "../utils/stage";
import { StudioWindow } from "./studio-window";
import { StudioTile } from "./studio-tile";

const STAGES: [Stage | "all", TranslationKey][] = [
  ["all", I18N_KEYS.ALL],
  [Stage.PROMPT, I18N_KEYS.NEEDS_PROMPT],
  [Stage.IMAGES, I18N_KEYS.WAITING_FOR_FLOW_IMAGES],
  [Stage.REVIEW, I18N_KEYS.TO_REVIEW],
  [Stage.READY, I18N_KEYS.READY_TO_POST],
];

/** The step a post idea needs next. */
const idFromHash: () => string | null = () => location.hash.slice(1).split("/")[1] ?? null;

/** Studio: a grid of post ideas; a click opens one in a large window with its three steps. */
export function CandidatesTab({ notify, go, active, refresh, status }: TabProps) {
  const { data, refetch }: ReturnType<typeof useStudio> = useStudio(active, notify);
  const items: CandidateView[] | null = data?.candidates ?? null;
  const publications: Publication[] = data?.publications ?? [];
  const [filter, setFilter]: State<Stage | "all"> = useState<Stage | "all">("all");
  const [openId, setOpenId]: State<string | null> = useState<string | null>(idFromHash);
  // The address holds the open post (#candidates/<id>): Back closes the window, a link reopens it.
  useEffect(() => {
    const onHashChange: () => void = () => setOpenId(idFromHash());
    addEventListener("hashchange", onHashChange);
    return () => removeEventListener("hashchange", onHashChange);
  }, []);
  const openPost: (id: string) => void = (id: string) => {
    location.hash = "candidates/" + id;
    setOpenId(id);
  };
  const switchPost: (id: string) => void = (id: string) => {
    history.replaceState(null, "", "#candidates/" + id); // moving between posts adds no Back steps
    setOpenId(id);
  };
  const closePost: () => void = () => {
    if (idFromHash()) history.back();
    setOpenId(null);
  };
  const reloadAll: () => Promise<void> = async () => {
    await refetch();
    refresh();
  };

  const inPost: Set<string> = new Set(publications.flatMap((publication) => publication.resultIds));
  const openEntries: { candidate: CandidateView; stage: Stage }[] = (items ?? [])
    .filter((candidate) => candidate.status !== CandidateStatus.DISCARDED)
    .map((candidate) => ({ candidate, stage: stageOf(candidate, inPost) }));
  const countByStage: (targetStage: Stage | "all") => number = (targetStage: Stage | "all") =>
    targetStage === "all"
      ? openEntries.filter((entry) => entry.stage !== Stage.POSTED).length
      : openEntries.filter((entry) => entry.stage === targetStage).length;
  const visibleCandidates: { candidate: CandidateView; stage: Stage }[] = openEntries.filter((entry) =>
    filter === "all" ? entry.stage !== Stage.POSTED : entry.stage === filter,
  );
  const currentEntry: { candidate: CandidateView; stage: Stage } | null | undefined = openId
    ? openEntries.find((entry) => entry.candidate.id === openId)
    : null;
  // Prev / next move inside the list on screen (or all, when the open post is not in it).
  const navigationList: { candidate: CandidateView; stage: Stage }[] =
    currentEntry && visibleCandidates.some((entry) => entry.candidate.id === currentEntry.candidate.id)
      ? visibleCandidates
      : openEntries;
  const currentIndex: number = currentEntry
    ? navigationList.findIndex((entry) => entry.candidate.id === currentEntry.candidate.id)
    : -1;
  const neighborId: (offset: number) => string | null = (offset: number) =>
    navigationList.length > 1 && currentIndex >= 0
      ? (navigationList[(currentIndex + offset + navigationList.length) % navigationList.length]?.candidate.id ?? null)
      : null;

  return (
    <section>
      <header className="bar">
        <h1>{tr(I18N_KEYS.STUDIO)}</h1>
        <span className="muted">{tr(I18N_KEYS.CLICK_POST_IDEA_1)}</span>
        <div className="grow" />
        <a className="button" href={FLOW_URL} target="_blank" rel="noreferrer">
          {tr(I18N_KEYS.OPEN_GOOGLE_FLOW)}
        </a>
      </header>
      <div className="chips filters" role="tablist">
        {STAGES.map(([stageKey, label]) => (
          <button
            key={stageKey}
            type="button"
            role="tab"
            aria-selected={filter === stageKey}
            className={"chip action" + (filter === stageKey ? " " + "on" : "")}
            onClick={() => setFilter(stageKey)}
          >
            {stageKey === "all" ? tr(label) : <span className="status-label">{tr(label)}</span>}{" "}
            <b>{countByStage(stageKey)}</b>
          </button>
        ))}
        {countByStage(Stage.POSTED) > 0 && (
          <button
            type="button"
            className={"chip action status-label" + (filter === Stage.POSTED ? " " + "on" : "")}
            onClick={() => setFilter(Stage.POSTED)}
          >
            {tr(I18N_KEYS.IN_A_POST)} <b>{countByStage(Stage.POSTED)}</b>
          </button>
        )}
      </div>
      {!items ? (
        <p className="muted status-label">{tr(I18N_KEYS.LOADING_ELLIPSIS)}</p>
      ) : visibleCandidates.length === 0 ? (
        <p className="muted">
          {filter === "all" ? (
            <>
              {tr(I18N_KEYS.NOTHING_HERE)}{" "}
              <button className="link" onClick={() => go("trends")}>
                {tr(I18N_KEYS.PICK_POST_TRENDS)}
              </button>
              .
            </>
          ) : (
            tr(I18N_KEYS.NOTHING_IN_THIS_STEP)
          )}
        </p>
      ) : (
        <div className="grid studio-grid">
          {visibleCandidates.map(({ candidate, stage }) => (
            <StudioTile
              key={candidate.id}
              c={candidate}
              stage={stage}
              onOpen={() => openPost(candidate.id)}
              onDiscard={() => {
                if (!confirm(tr(I18N_KEYS.DISCARD_POST_IDEA_RETURN))) return;
                api(`/api/candidates/${candidate.id}/discard`, { method: "POST" })
                  .then(async () => {
                    await reloadAll();
                    notify(tr(I18N_KEYS.RETURNED_TO_TRENDS));
                  })
                  .catch((error) => notify(error.message, "error"));
              }}
            />
          ))}
        </div>
      )}
      {currentEntry && (
        <StudioWindow
          key={currentEntry.candidate.id}
          c={currentEntry.candidate}
          stage={currentEntry.stage}
          inPost={inPost}
          notify={notify}
          go={go}
          autoPublish={!!status?.autoPublish}
          watermarkEnabled={status?.features?.watermarkGeneralTab === true}
          position={`${currentIndex + 1}/${navigationList.length}`}
          onPrev={neighborId(-1) ? () => switchPost(neighborId(-1)!) : null}
          onNext={neighborId(1) ? () => switchPost(neighborId(1)!) : null}
          onClose={closePost}
          onChanged={reloadAll}
        />
      )}
    </section>
  );
}
