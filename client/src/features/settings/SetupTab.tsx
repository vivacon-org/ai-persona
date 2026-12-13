import "./settings.css";
import { useEffect, useState } from "react";
import { ago, api } from "@/shared/api/api";
import type { Source } from "@/features/trends";
import type { Growth, HashtagSlot } from "./api";
import { Panel, useBusy } from "@/shared/components/components";
import type { TabProps } from "@/shared/types/tab";
import { KeysPanel } from "./KeysPanel";
import { TuningPanel } from "./TuningPanel";
import { PersonaPanel } from "./PersonaPanel";
import { GrowthCell } from "./GrowthCell";
import { LimitRow } from "@/shared/components/limits";
import { Meter } from "@/shared/components/limits";
import { limitItems } from "@/shared/components/limits";
import { AccountPanel } from "./AccountPanel";
import { LogsPanel } from "./LogsPanel";

export function SetupTab({ notify, status, active, refresh }: TabProps) {
  const [sources, setSources] = useState<Source[]>([]);
  const [name, setName] = useState("");
  const [kind, setKind] = useState<"account" | "hashtag">("account");
  const [busy, run] = useBusy();
  const [slots, setSlots] = useState<HashtagSlot[]>([]);
  const [growth, setGrowth] = useState<Growth[]>([]);
  const load = () =>
    api<{ sources: Source[]; hashtags: HashtagSlot[]; growth: Growth[] }>("/api/setup")
      .then((d) => { setSources(d.sources); setSlots(d.hashtags); setGrowth(d.growth); })
      .catch((e) => notify(e.message, "error"));
  useEffect(() => {
    if (active) load();
  }, [active]);
  const err = (m: string) => notify(m, "error");
  const used = status?.hashtagsThisWeek ?? slots.length;
  const add = (k: "account" | "hashtag", n: string) => {
    const tag = n.replace(/^[@#]/, "").toLowerCase();
    if (k === "hashtag" && !slots.some((s) => s.name === tag)) {
      const free = slots[0] ? new Date(slots[0].freeAt).toLocaleString() : "";
      if (used >= 30) return notify(`All 30 hashtag slots are used this week. The next one frees up ${free}.`, "error");
      if (used >= 25 && !confirm(`This uses 1 of your last ${30 - used} hashtag slots for 7 days. Add #${tag}?`)) return;
    }
    run("add", async () => {
      await api("/api/sources", { json: { kind: k, name: n } });
      setName(""); // only after it worked, so a typo can be fixed
      await load();
      refresh();
      notify(`Watching ${k === "account" ? "@" : "#"}${tag} — fetching posts in the background`);
    }, err);
  };
  const growthOf = (id: string) => growth.find((g) => g.sourceId === id);

  return (
    <section>
      <header className="bar"><h1>Settings</h1><span className="muted">What the app watches, the hashtag budget and the connections.</span></header>
      <Panel id="watch" title="What we watch" keepExtra extra={<span className="muted small">{sources.filter((s) => s.active).length} active</span>}>
        <p className="muted small">
          Accounts must be business or creator accounts. While the server runs, accounts are checked every {status?.accountEveryHours ?? "?"} h and hashtags every {status?.hashtagEveryHours ?? "?"} h.
          Posts from accounts rank {status?.accountPriority ?? "?"}× higher in Trends.
          Pause hides a source's posts in Trends (Resume shows them again); Remove deletes them.
        </p>
        <div className="row">
          <select value={kind} onChange={(e) => setKind(e.target.value as "account" | "hashtag")}>
            <option value="account">Account</option>
            <option value="hashtag">Hashtag</option>
          </select>
          <input className="grow" placeholder={kind === "account" ? "username or instagram.com link" : "#hashtag"} value={name}
            onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === "Enter" && name && !busy && add(kind, name)} />
          <button className="primary" disabled={!name || !!busy} onClick={() => add(kind, name)}>{busy === "add" ? "Adding…" : "Add"}</button>
        </div>
        <table>
          <tbody>
            {sources.map((s) => (
              <tr key={s.id} className={s.active ? "" : "off"}>
                <td>{s.kind === "account" ? "@" : "#"}{s.name}</td>
                <td className="small muted">{s.lastFetchedAt ? "fetched " + ago(s.lastFetchedAt) : "not fetched yet"}</td>
                <td className="small">{s.kind === "account" ? (() => { const g = growthOf(s.id); return g ? <GrowthCell g={g} /> : <GrowthCell />; })() : null}</td>
                <td className="small error-text">{s.lastError}</td>
                <td className="right">
                  <button disabled={!!busy} onClick={() => run("t" + s.id, async () => {
                    await api(`/api/sources/${encodeURIComponent(s.id)}`, { method: "PATCH", json: { active: !s.active } });
                    await load();
                    refresh();
                  }, err)}>{busy === "t" + s.id ? "…" : s.active ? "Pause" : "Resume"}</button>
                  <button className="danger" disabled={!!busy} onClick={() => {
                    if (!confirm(`Remove ${s.kind === "account" ? "@" : "#"}${s.name}? Its posts in Trends are removed too (picked and skipped posts stay).`)) return;
                    run("d" + s.id, async () => {
                      const r = await api<{ removedPosts: number }>(`/api/sources/${encodeURIComponent(s.id)}`, { method: "DELETE" });
                      await load();
                      refresh();
                      notify(`Removed, with ${r.removedPosts} posts from Trends`);
                    }, err);
                  }}>Remove</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </Panel>
      <Panel id="hashtags" title="Hashtag budget" keepExtra extra={<span className="muted small">{Math.max(0, 30 - used)} of 30 left</span>}>
        <Meter label="Different hashtags looked up in the last 7 days (Instagram allows 30)" used={used} max={30} />
        <div className="budget-line">
          <span><b>{Math.max(0, 30 - used)}</b> new hashtags left</span>
          {slots[0] && <span className="muted">next slot frees {new Date(slots[0].freeAt).toLocaleDateString([], { weekday: "short", day: "numeric", month: "short" })}</span>}
          <span className="muted">Re-adding a hashtag from the list is free. Accounts don't count.</span>
        </div>
        {slots.length > 0 && (
          <details className="fold">
            <summary>Show which hashtags hold a slot ({slots.length})</summary>
            <table className="small">
              <tbody>
                {slots.map((h) => (
                  <tr key={h.name}>
                    <td>#{h.name}{sources.some((s) => s.kind === "hashtag" && s.name === h.name) ? <span className="badge published status-label"> watched</span> : <span className="muted status-label"> (not watched)</span>}</td>
                    <td className="muted">last read {ago(h.lastUsedAt)}</td>
                    <td className="right muted">slot free {new Date(h.freeAt).toLocaleDateString([], { weekday: "short", day: "numeric", month: "short" })}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </details>
        )}
      </Panel>
      <PersonaPanel notify={notify} active={active} />
      <TuningPanel notify={notify} refresh={refresh} active={active} />
      <KeysPanel notify={notify} refresh={refresh} active={active} />
      <Panel id="limits" title="Connections and limits">
        {status ? <div className="limit-list">{limitItems(status).filter((x) => x.name !== "Hashtags").map((x) => <LimitRow key={x.name} item={x} detailed />)}</div>
          : <p className="muted status-label">Loading…</p>}
      </Panel>
      <LogsPanel notify={notify} active={active} />
      <AccountPanel />
    </section>
  );
}

