import type { Status } from "@/shared/api/api";

export function Meter({ label, used, max, unit = "", onClick }: { label: string; used: number; max: number; unit?: string; onClick?: () => void }) {
  const pct = Math.min(100, (used / max) * 100);
  const level = pct >= 90 ? "bad" : pct >= 75 ? "warn" : "";
  return (
    <div className={"meter " + level} onClick={onClick} role={onClick ? "button" : undefined}>
      <div className="row small"><span className="grow">{label}</span><span>{used}{unit} / {max}{unit}</span></div>
      <div className="bar-track" role="progressbar" aria-valuenow={used} aria-valuemax={max} aria-label={label}>
        <div className="bar-fill" style={{ width: pct + "%" }} />
      </div>
    </div>
  );
}


/** One service or quota: its state, its use and what to know about it. */
export interface LimitItem {
  name: string;
  short: string;
  level: "ok" | "warn" | "bad";
  state: string;
  used?: number;
  max?: number;
  unit?: string;
  note?: string;
}

/** Connections and quotas in one list, used by Today (only the ones that need attention) and Settings (all). */
export function limitItems(s: Status): LimitItem[] {
  const lvl = (used: number, max: number): LimitItem["level"] => (used / max >= 0.9 ? "bad" : used / max >= 0.75 ? "warn" : "ok");
  const reset = new Date(s.quotaResetsAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  return [
    {
      name: "Meta API", short: "Meta", unit: "%", used: s.metaUsage, max: 100,
      level: !s.meta || s.metaPausedUntil ? "bad" : lvl(s.metaUsage, 100),
      state: !s.meta ? "not connected (META_ACCESS_TOKEN is empty)" : s.metaPausedUntil ? `paused until ${new Date(s.metaPausedUntil).toLocaleTimeString()}` : "connected",
      note: "App usage in the last hour. At 75% only accounts are read; at 90% the app pauses for an hour.",
    },
    ...s.geminiUsage.map((u): LimitItem => ({
      name: u.model, short: u.model.replace("gemini-", ""), used: u.used, ...(u.limit ? { max: u.limit.rpd } : {}),
      level: !s.gemini ? "bad" : u.limit ? lvl(u.used, u.limit.rpd) : "ok",
      state: !s.gemini ? "not connected (GEMINI_API_KEY is empty)" : "connected",
      note: `Calls today${u.limit ? `, max ${u.limit.rpm} per minute` : ""}. Resets at ${reset} (midnight Pacific).`,
    })),
    {
      name: "Hashtags", short: "hashtags", used: s.hashtagsThisWeek, max: 30, level: lvl(s.hashtagsThisWeek, 30), state: "Instagram limit",
      note: "Different hashtags looked up in the last 7 days.",
    },
    {
      name: "Auto-publishing", short: "auto-publish", level: "ok", state: s.autoPublish ? "on" : "off",
      note: s.autoPublish ? "Scheduled posts are sent by the app." : "Needs a public image link (after the move to Cloudflare). Post by hand for now.",
    },
  ];
}

export function LimitRow({ item, detailed }: { item: LimitItem; detailed?: boolean }) {
  const dot = item.level === "bad" ? "off" : item.state === "off" ? "" : "on";
  return (
    <div className={"limit-row " + item.level}>
      <div className="row small">
        <i className={"dot " + dot} />
        <b>{item.name}</b>
        <span className="muted status-label">{item.state}</span>
        <span className="grow" />
        {item.max !== undefined && <span>{item.used}{item.unit ?? ""} / {item.max}{item.unit ?? ""}</span>}
      </div>
      {item.max !== undefined && (
        <div className={"meter " + (item.level === "ok" ? "" : item.level)}>
          <div className="bar-track" role="progressbar" aria-valuenow={item.used} aria-valuemax={item.max} aria-label={item.name}>
            <div className="bar-fill" style={{ width: Math.min(100, ((item.used ?? 0) / item.max) * 100) + "%" }} />
          </div>
        </div>
      )}
      {detailed && item.note && <div className="small muted">{item.note}</div>}
    </div>
  );
}
