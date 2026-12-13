import { Panel } from "@/shared/components/components";
import { useEffect, useState } from "react";
import { api } from "@/shared/api/api";
import type { TabProps } from "@/shared/types/tab";

import type { LogData } from "./api";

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
    api<LogRow[]>("/api/logs" + (everything ? "?level=all" : "")).then(setRows).catch((error) => notify(error.message, "error"));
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
              {rows.map((row, index) => (
                <tr key={index}>
                  <td className="muted nowrap">{new Date(row.at).toLocaleString([], { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}</td>
                  <td><span className={"badge status-label " + BADGE[row.level]}>{row.level}</span></td>
                  <td className="log-msg">{row.msg}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Panel>
  );
}
