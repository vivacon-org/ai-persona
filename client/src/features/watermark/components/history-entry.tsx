import { useId, useState, type JSX } from "react";
import classes from "@/features/watermark/styles/classes";
import type { WatermarkHistoryEntry } from "@/features/watermark/types";
import {
  findCustomWatermarkScript,
  parseCustomWatermarkStep,
  type CustomWatermarkScript,
} from "@/features/watermark/utils/custom-scripts";
import { ITEM_BADGE } from "@/features/watermark/utils/item-badge";
import { api } from "@/shared/api";
import { Badge, Button } from "@/shared/components";
import { useBusy } from "@/shared/hooks";
import { I18N_KEYS, locale, tr, translateExternalText } from "@/shared/i18n";
import { joinClasses } from "@/shared/styles/join-classes";
import type { State } from "@/shared/types";

function duration(milliseconds: number): string {
  const seconds: number = Math.max(0, Math.round(milliseconds / 1000));
  return seconds < 60 ? `${seconds} s` : `${Math.floor(seconds / 60)} min ${seconds % 60} s`;
}

/** One attempt: what ran on which file, how it ended, and its log (loaded when asked for). */
export function HistoryEntry({
  endpoint,
  scripts,
  attempt,
}: {
  endpoint: string;
  scripts: readonly CustomWatermarkScript[];
  attempt: WatermarkHistoryEntry;
}): JSX.Element {
  const logId: string = useId();
  const [logs, setLogs]: State<string[] | null> = useState<string[] | null>(null);
  const [error, setError]: State<string | null> = useState<string | null>(null);
  const [busy, run]: ReturnType<typeof useBusy> = useBusy();
  const { name, status, model, scriptId, scriptVersion, started, finished, resultName, removed } = attempt;
  const script: string | null =
    scriptId &&
    `${findCustomWatermarkScript(scriptId, scripts)?.name ?? scriptId}${scriptVersion ? ` v${scriptVersion}` : ""}`;
  const facts: (string | null)[] = [
    new Date(started).toLocaleString(locale()),
    finished === null ? null : duration(finished - started),
    script ?? model,
    removed ? tr(I18N_KEYS.REMOVED_FROM_LIST) : null,
  ];

  const toggleLog: () => void = () => {
    if (logs) {
      setLogs(null);
      return;
    }
    setError(null);
    void run(
      "log",
      async () => {
        const url: string = `${endpoint}/history/${encodeURIComponent(attempt.id)}/logs`;
        const { logs: lines }: { logs: string[] } = await api<{ logs: string[] }>(url);
        setLogs(lines.map((line) => parseCustomWatermarkStep(line)?.message ?? line));
      },
      setError,
    );
  };

  return (
    <div className={classes.wmScriptCard} role="listitem">
      <div className={classes.wmHistoryHead}>
        <b className={classes.wmQName} title={name}>
          {name}
        </b>
        <Badge tone={ITEM_BADGE[status].cls} status>
          {tr(ITEM_BADGE[status].label)}
        </Badge>
      </div>
      <div className={joinClasses(classes.small, classes.muted)}>{facts.filter(Boolean).join(" · ")}</div>
      {attempt.error && (
        <p className={joinClasses(classes.small, classes.errorText, classes.wmHistoryError)}>
          {translateExternalText(attempt.error)}
        </p>
      )}
      <div className={classes.row}>
        <Button
          className={classes.wmHistoryToggle}
          disabled={Boolean(busy)}
          aria-expanded={logs !== null}
          aria-controls={logId}
          aria-label={tr(logs ? I18N_KEYS.HIDE_LOG_OF_VALUE1 : I18N_KEYS.SHOW_LOG_OF_VALUE1, { value1: name })}
          onClick={toggleLog}
        >
          {tr(logs ? I18N_KEYS.HIDE_LOG : I18N_KEYS.SHOW_LOG)}
        </Button>
        {resultName && !removed && (
          <a
            className={classes.small}
            href={`${endpoint}/media/${encodeURIComponent(attempt.itemId)}/after`}
            download={resultName}
          >
            {resultName}
          </a>
        )}
      </div>
      {error && <p className={joinClasses(classes.small, classes.errorText, classes.wmHistoryError)}>{error}</p>}
      <div id={logId} hidden={!logs}>
        {logs && (
          <pre className={classes.wmHistoryLog} tabIndex={0}>
            {logs.join("\n") || tr(I18N_KEYS.ATTEMPT_WROTE_NO_LOG)}
          </pre>
        )}
      </div>
    </div>
  );
}
