import classes from "@/features/settings/styles/classes";
import { joinClasses } from "@/shared/styles/join-classes";
import { I18N_KEYS, locale, tr, translateExternalText } from "@/shared/i18n";
import type { State, TabProps } from "@/shared/types";
import { Badge, Panel, RefreshBar, RefreshButton, StatusMessage, TableScroll, Button } from "@/shared/components";
import { useBusy } from "@/shared/hooks";
import { visibly } from "@/shared/utils";
import { useEffect, useState, type JSX } from "react";
import { api } from "@/shared/api";

import type { LogData } from "@/features/settings/types";

type LogRow = {
  at: number;
  level: "info" | "warn" | "error";
  msg: string;
  data: LogData | null;
};
const BADGE = {
  error: "failed",
  warn: "fire",
  info: "light",
} as const;

/** The app log of the last 7 days (same on the Mac and on Cloudflare). Problems only, unless "Everything". */
export function LogsPanel({ notify, active }: Pick<TabProps, "notify" | "active">): JSX.Element {
  const [all, setAll]: State<boolean> = useState(false);
  const [rows, setRows]: State<LogRow[] | null> = useState<LogRow[] | null>(null);
  const load: (everything?: boolean) => Promise<void> = (everything = all) =>
    api<LogRow[]>("/api/logs" + (everything ? "?level=all" : ""))
      .then(setRows)
      .catch((error) => notify(error.message, "error"));
  const [busy, run]: ReturnType<typeof useBusy> = useBusy();
  const reload: () => void = () =>
    void run(
      "refresh",
      () => visibly(() => load()),
      (message) => notify(message, "error"),
    );
  useEffect(() => {
    if (active) load();
  }, [active, all]);
  return (
    <Panel
      title={tr(I18N_KEYS.LOGS)}
      extra={
        <>
          <Button className={all ? "" : classes.primary} onClick={() => setAll(false)}>
            {tr(I18N_KEYS.PROBLEMS)}
          </Button>
          <Button className={all ? classes.primary : ""} onClick={() => setAll(true)}>
            {tr(I18N_KEYS.EVERYTHING)}
          </Button>
          <RefreshButton refreshing={Boolean(busy)} onClick={reload} />
        </>
      }
    >
      <RefreshBar refreshing={Boolean(busy)} />
      <p className={joinClasses(classes.muted, classes.small)}>{tr(I18N_KEYS.LAST_7_DAYS_MAC)}</p>
      {rows === null ? (
        <StatusMessage tone="loading" />
      ) : rows.length === 0 ? (
        <StatusMessage>{all ? tr(I18N_KEYS.NOTHING_LOGGED_YET) : tr(I18N_KEYS.NO_PROBLEMS_LAST_7)}</StatusMessage>
      ) : (
        <TableScroll label={tr(I18N_KEYS.LOGS)} className={classes.logList}>
          <table className={classes.small}>
            <tbody>
              {rows.map((row, index) => (
                <tr key={index}>
                  <td className={joinClasses(classes.muted, classes.nowrap)}>
                    {new Date(row.at).toLocaleString(locale(), {
                      day: "numeric",
                      month: "short",
                      hour: "2-digit",
                      minute: "2-digit",
                    })}
                  </td>
                  <td>
                    <Badge tone={BADGE[row.level]} status>
                      {translateExternalText(row.level)}
                    </Badge>
                  </td>
                  <td className={classes.logMsg}>{row.msg}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableScroll>
      )}
    </Panel>
  );
}
