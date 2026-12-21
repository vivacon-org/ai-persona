import classes from "@/features/studio/styles/classes";
import { joinClasses } from "@/shared/styles/join-classes";
import type { MediaItem } from "@/shared/types";
import { I18N_KEYS, tr } from "@/shared/i18n";
import { ResultStatus } from "@/shared/enums";
import { useEffect, type JSX } from "react";
import { typing } from "@/shared/utils";
import type { CandidateView, FlowResult } from "@/features/studio/types";
import { ComparisonGrid, IgImage, Modal, ModalHeader, ResultMedia } from "@/shared/components";
import { ResultButtons } from "./result-buttons";
import { shapeOk } from "@/features/studio/utils/shape-ok";

export function Compare({
  c: candidate,
  rid: resultId,
  busy,
  onMove,
  onClose,
  onStatus,
}: {
  c: CandidateView;
  rid: string;
  busy: boolean;
  onMove: (resultId: string) => void;
  onClose: () => void;
  onStatus: (resultId: string, status: FlowResult["status"]) => void;
}): JSX.Element | null {
  const currentIndex: number = Math.max(
    0,
    candidate.results.findIndex((item) => item.id === resultId),
  );
  const result: FlowResult | undefined = candidate.results[currentIndex];
  useEffect(() => {
    const handleKeyDown: (event: KeyboardEvent) => void = (event: KeyboardEvent) => {
      if (typing(event) || busy || !result) return;
      const pressedKey: string = event.key.toLowerCase();
      if (pressedKey === "g") onStatus(result.id, ResultStatus.GOOD);
      else if (pressedKey === "d") onStatus(result.id, ResultStatus.DISCARDED);
      else if (pressedKey === "u") onStatus(result.id, ResultStatus.PENDING);
      else if (pressedKey === "arrowright") {
        const nextResult: FlowResult | undefined = candidate.results[(currentIndex + 1) % candidate.results.length];
        if (nextResult) onMove(nextResult.id);
      } else if (pressedKey === "arrowleft") {
        const prevResult: FlowResult | undefined =
          candidate.results[(currentIndex - 1 + candidate.results.length) % candidate.results.length];
        if (prevResult) onMove(prevResult.id);
      } else return;
      event.preventDefault();
    };
    addEventListener("keydown", handleKeyDown);
    return () => removeEventListener("keydown", handleKeyDown);
  }, [result, currentIndex, busy]);
  if (!result) return null;
  const referenceMedia: MediaItem | undefined = candidate.media[result.mediaIndex ?? candidate.mediaIndex];
  return (
    <Modal title={tr(I18N_KEYS.COMPARE)} onClose={onClose} wide>
      <ModalHeader
        heading={`${tr(I18N_KEYS.IMAGE)} ${currentIndex + 1} ${tr(I18N_KEYS.OF)} ${candidate.results.length}`}
        onClose={onClose}
      >
        <span className={joinClasses(classes.small, classes.muted)}>{tr(I18N_KEYS.KEYS_G_GOOD_D)}</span>
      </ModalHeader>
      <ComparisonGrid>
        <figure>
          <IgImage item={referenceMedia} title={tr(I18N_KEYS.REFERENCE_TREND_POST)} />
          <figcaption className={joinClasses(classes.small, classes.muted)}>{tr(I18N_KEYS.REFERENCE)}</figcaption>
        </figure>
        <figure className={joinClasses(classes.result, classes[result.status])}>
          <ResultMedia file={result.file} alt={tr(I18N_KEYS.FLOW_RESULT)} />
          <figcaption className={classes.row}>
            <span className={joinClasses(classes.small, classes.muted, classes.grow)}>
              {tr(I18N_KEYS.FLOW)}
              {result.width ? ` · ${result.width}×${result.height}` : ""}
              {!shapeOk(result) ? " " + tr(I18N_KEYS.SHAPE_NOT_ALLOWED_INSTAGRAM) : ""}
            </span>
            <ResultButtons r={result} busy={busy} onStatus={(status) => onStatus(result.id, status)} />
          </figcaption>
        </figure>
      </ComparisonGrid>
    </Modal>
  );
}
