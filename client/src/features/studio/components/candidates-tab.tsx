import type { StudioWatermarkSlot } from "@/shared/types/studio-watermark";
import classes from "@/features/studio/styles/classes";
import { type TranslationKey, I18N_KEYS, tr } from "@/shared/i18n";
import {
  InfiniteList,
  PageHeader,
  ButtonLink,
  FilterGroup,
  type FilterOption,
  Button,
  StatusMessage,
} from "@/shared/components";
import { FLOW_URL } from "@/features/studio/utils/flow-url";
import { useStudio } from "@/features/studio/api/use-studio";
import type { State, TabProps } from "@/shared/types";
import { CandidateStatus } from "@/shared/enums";
import { useEffect, useState, type JSX } from "react";
import { api } from "@/shared/api";
import type { Publication } from "@/features/publishing";
import type { CandidateView } from "@/features/studio/types";
import { stageOf, Stage } from "@/features/studio/utils/stage";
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
export function CandidatesTab({
  notify,
  go,
  active,
  refresh,
  status,
  renderWatermark,
}: TabProps & StudioWatermarkSlot): JSX.Element {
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
  const filters: FilterOption<Stage | "all">[] = STAGES.map(([stage, label]) => ({
    value: stage,
    label: tr(label),
    count: countByStage(stage),
  }));
  const postedCount: number = countByStage(Stage.POSTED);
  if (postedCount > 0)
    filters.push({
      value: Stage.POSTED,
      label: tr(I18N_KEYS.IN_A_POST),
      count: postedCount,
    });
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
      <PageHeader title={tr(I18N_KEYS.STUDIO)} description={tr(I18N_KEYS.CLICK_POST_IDEA_1)}>
        <ButtonLink href={FLOW_URL} target="_blank" rel="noreferrer">
          {tr(I18N_KEYS.OPEN_GOOGLE_FLOW)}
        </ButtonLink>
      </PageHeader>
      <FilterGroup label={tr(I18N_KEYS.STUDIO)} options={filters} value={filter} onChange={setFilter} />
      {!items ? (
        <StatusMessage tone="loading" />
      ) : visibleCandidates.length === 0 ? (
        <p className={classes.muted}>
          {filter === "all" ? (
            <>
              {tr(I18N_KEYS.NOTHING_HERE)}{" "}
              <Button variant="link" onClick={() => go("trends")}>
                {tr(I18N_KEYS.PICK_POST_TRENDS)}
              </Button>
              .
            </>
          ) : (
            tr(I18N_KEYS.NOTHING_IN_THIS_STEP)
          )}
        </p>
      ) : (
        <InfiniteList items={visibleCandidates} active={active} key={filter}>
          {({ candidate, stage }) => (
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
          )}
        </InfiniteList>
      )}
      {currentEntry && (
        <StudioWindow
          key={currentEntry.candidate.id}
          c={currentEntry.candidate}
          stage={currentEntry.stage}
          inPost={inPost}
          notify={notify}
          go={go}
          status={status}
          renderWatermark={renderWatermark}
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
