import { I18N_KEYS, tr } from "@/shared/i18n";
import { ResultStatus } from "@/shared/enums";
import type { FlowResult } from "../types";

export function ResultButtons({
  r: result,
  busy,
  inPost,
  onStatus,
  onRemove,
  onPublish,
}: {
  r: FlowResult;
  busy: boolean;
  inPost?: boolean;
  onStatus: (status: FlowResult["status"]) => void;
  onRemove?: () => void;
  onPublish?: () => void;
}) {
  if (result.status === ResultStatus.GOOD) {
    return (
      <>
        <span className="badge hot status-label">{tr(I18N_KEYS.APPROVED)}</span>
        <button
          disabled={busy || inPost}
          title={inPost ? tr(I18N_KEYS.POST_DISCARD_POST_POSTS) : undefined}
          onClick={() => onStatus(ResultStatus.PENDING)}
        >
          {tr(I18N_KEYS.UNDO)}
        </button>
        {onPublish && <button onClick={onPublish}>{tr(I18N_KEYS.POST_WITH_ARROW)}</button>}
      </>
    );
  }
  if (result.status === ResultStatus.DISCARDED) {
    return (
      <>
        <span className="badge status-label">{tr(I18N_KEYS.DISCARDED)}</span>
        <button disabled={busy} onClick={() => onStatus(ResultStatus.PENDING)}>
          {tr(I18N_KEYS.UNDO)}
        </button>
        {onRemove && (
          <button
            className="danger quiet"
            disabled={busy}
            title={tr(I18N_KEYS.DELETE_FILE_PERMANENTLY)}
            onClick={onRemove}
          >
            {tr(I18N_KEYS.DELETE)}
          </button>
        )}
      </>
    );
  }
  return (
    <>
      <button className="primary" disabled={busy} onClick={() => onStatus(ResultStatus.GOOD)}>
        {tr(I18N_KEYS.APPROVE)}
      </button>
      <button className="danger" disabled={busy} onClick={() => onStatus(ResultStatus.DISCARDED)}>
        {tr(I18N_KEYS.DISCARD)}
      </button>
    </>
  );
}
