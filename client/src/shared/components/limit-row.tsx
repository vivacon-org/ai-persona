import type { LimitItem } from "@/shared/types";
import { ProgressBar } from "./progress-bar";

export function LimitRow({ item, detailed }: { item: LimitItem; detailed?: boolean }) {
  const dot: "" | "off" | "on" = item.level === "bad" ? "off" : item.enabled === false ? "" : "on";
  return (
    <div className={"limit-row " + item.level}>
      <div className="row small">
        <i className={"dot " + dot} />
        <b>{item.name}</b>
        <span className="muted status-label">{item.state}</span>
        <span className="grow" />
        {item.max !== undefined && (
          <span>
            {item.used}
            {item.unit ?? ""} / {item.max}
            {item.unit ?? ""}
          </span>
        )}
      </div>
      {item.max !== undefined && (
        <div className={"meter " + (item.level === "ok" ? "" : item.level)}>
          <ProgressBar label={item.name} value={item.used ?? null} max={item.max} />
        </div>
      )}
      {detailed && item.note && <div className="small muted">{item.note}</div>}
    </div>
  );
}
