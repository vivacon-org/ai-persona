import { Badge, Button } from "@/shared/components";
import { I18N_KEYS, tr } from "@/shared/i18n";
import { ResultStatus } from "@/shared/enums";
import type { FlowResult } from "@/features/studio/types";
import type { JSX } from "react";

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
}): JSX.Element {
  if (result.status === ResultStatus.GOOD) {
    return (
      <>
        <Badge tone="hot" status>
          {tr(I18N_KEYS.APPROVED)}
        </Badge>
        <Button
          disabled={busy || inPost}
          title={inPost ? tr(I18N_KEYS.POST_DISCARD_POST_POSTS) : undefined}
          onClick={() => onStatus(ResultStatus.PENDING)}
        >
          {tr(I18N_KEYS.UNDO)}
        </Button>
        {onPublish && <Button onClick={onPublish}>{tr(I18N_KEYS.POST_WITH_ARROW)}</Button>}
      </>
    );
  }
  if (result.status === ResultStatus.DISCARDED) {
    return (
      <>
        <Badge status>{tr(I18N_KEYS.DISCARDED)}</Badge>
        <Button disabled={busy} onClick={() => onStatus(ResultStatus.PENDING)}>
          {tr(I18N_KEYS.UNDO)}
        </Button>
        {onRemove && (
          <Button
            variant="danger-quiet"
            disabled={busy}
            title={tr(I18N_KEYS.DELETE_FILE_PERMANENTLY)}
            onClick={onRemove}
          >
            {tr(I18N_KEYS.DELETE)}
          </Button>
        )}
      </>
    );
  }
  return (
    <>
      <Button variant="primary" disabled={busy} onClick={() => onStatus(ResultStatus.GOOD)}>
        {tr(I18N_KEYS.APPROVE)}
      </Button>
      <Button variant="danger" disabled={busy} onClick={() => onStatus(ResultStatus.DISCARDED)}>
        {tr(I18N_KEYS.DISCARD)}
      </Button>
    </>
  );
}
