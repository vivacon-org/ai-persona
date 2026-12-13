import { Panel } from "../../../client/components";
import { useEffect, useState } from "react";
import { api } from "../../../client/api";
import type { TabProps } from "../../../client/App";

import type { LogData } from "../../shared/domain/valueobject/log-level";

interface LogRow {
  at: number;
  level: "info" | "warn" | "error";
  msg: string;
  data: LogData | null;
}
const BADGE = { error: "failed", warn: "fire", info: "light" } as const;

/** The app log of the last 7 days (same on the Mac and on Cloudflare). Problems only, unless "Everything". */
export function LogsPanel({ notify, active }: Pick<TabProps, "notify" | "active">) {
  const [all, setAll] = useState(false);
  const [rows, setRows] = useState<LogRow[] | null>(null);
  const load = (everything = all) =>
    api<LogRow[]>("/api/logs" + (everything ? "?level=all" : "")).then(setRows).catch((e) => notify(e.message, "error"));
  useEffect(() => {
    if (active) load();
  }, [active, all]);
  return (
    <Panel id="logs" title="Logs" extra={<>
      <button className={all ? "" : "primary"} onClick={() => setAll(false)}>Problems</button>
      <button className={all ? "primary" : ""} onClick={() => setAll(true)}>Everything</button>
      <button onClick={() => load()}>Refresh</button>
    </>}>
      <p className="muted small">The last 7 days. On the Mac the full log is also in ~/ai-persona/logs (14 days); on Cloudflare, in Workers Logs or with npm run cf:logs.</p>
      {rows === null ? <p className="muted status-label">Loading…</p> : rows.length === 0 ? <p className="muted">{all ? "Nothing logged yet." : "No problems in the last 7 days."}</p> : (
        <div className="log-list">
          <table className="small">
            <tbody>
              {rows.map((r, i) => (
                <tr key={i}>
                  <td className="muted nowrap">{new Date(r.at).toLocaleString([], { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}</td>
                  <td><span className={"badge status-label " + BADGE[r.level]}>{r.level}</span></td>
                  <td className="log-msg">{r.msg}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Panel>
  );
}
