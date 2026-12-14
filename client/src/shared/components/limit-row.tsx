import type { LimitItem } from "@/shared/types";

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
          <div
            className="bar-track"
            role="progressbar"
            aria-valuenow={item.used}
            aria-valuemax={item.max}
            aria-label={item.name}
          >
            <div className="bar-fill" style={{ width: Math.min(100, ((item.used ?? 0) / item.max) * 100) + "%" }} />
          </div>
        </div>
      )}
      {detailed && item.note && <div className="small muted">{item.note}</div>}
    </div>
  );
}
