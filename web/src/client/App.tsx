import { useCallback, useEffect, useState } from "react";
import { api, type AuthStatus, type CandidateView, type FlowResult, type Publication, type Status } from "./api";
import { Login } from "./Login";
import { TodayTab } from "./tabs/Today";
import { TrendsTab } from "./tabs/Trends";
import { CandidatesTab } from "./tabs/Candidates";
import { WatermarkTab } from "@watermark-tab";
import { PublishTab } from "./tabs/Publish";
import { SetupTab } from "./tabs/Setup";
import { Icon } from "./icons";
import { stagesOf } from "./stage";

const ALL_TABS = [
  ["today", "Today"],
  ["trends", "Trends"],
  ["candidates", "Studio"],
  ["watermark", "Watermark"],
  ["publish", "Posts"],
  ["setup", "Settings"],
] as const;
const TABS = ALL_TABS.filter(([id]) => id !== "watermark" || __FEATURE_WATERMARK__);
/** The daily workflow in the main menu; Settings sits at the bottom of the menu. */
const MAIN_TABS = TABS.filter(([id]) => id !== "setup");
export type Tab = (typeof ALL_TABS)[number][0];
const isTab = (s: string): s is Tab => TABS.some(([id]) => id === s);
const tabFromHash = (): Tab => {
  const raw = location.hash.slice(1).split("/")[0]; // "candidates/<id>" opens one post in Studio
  // Old links: Flow results is part of Studio, History is part of Posts.
  const h = raw === "results" ? "candidates" : raw === "history" ? "publish" : raw;
  return isTab(h) ? h : "today";
};

export interface ToastAction {
  label: string;
  run: () => void;
}
export type Notify = (message: string, kind?: "ok" | "error", action?: ToastAction) => void;

/** What waits for the user in each step of the workflow (shown as badges and on Today). */
export interface Counts {
  needPrompt: number;
  needImages: number;
  toReview: number;
  ready: number;
  drafts: number;
  failed: number;
  scheduled: number;
}

async function loadCounts(): Promise<Counts> {
  const [cands, results, pubs] = await Promise.all([
    api<CandidateView[]>("/api/candidates"), api<FlowResult[]>("/api/results"), api<Publication[]>("/api/publications"),
  ]);
  const st = stagesOf(cands, pubs);
  const used = new Set(pubs.filter((p) => p.status !== "draft" && p.status !== "failed").flatMap((p) => p.resultIds));
  const inDraft = new Set(pubs.filter((p) => p.status === "draft" || p.status === "failed").flatMap((p) => p.resultIds));
  return {
    // Same rule as the Studio filters (stage.ts), so the badge and the page always agree.
    needPrompt: st.prompt,
    needImages: st.images,
    toReview: st.review,
    ready: results.filter((r) => r.status === "good" && !used.has(r.id) && !inDraft.has(r.id)).length,
    drafts: pubs.filter((p) => p.status === "draft").length,
    failed: pubs.filter((p) => p.status === "failed").length,
    scheduled: pubs.filter((p) => p.status === "scheduled").length,
  };
}

const badgeOf = (t: Tab, c: Counts | null): number => {
  if (!c) return 0;
  if (t === "candidates") return c.needPrompt + c.needImages + c.toReview;
  if (t === "publish") return c.drafts + c.failed;
  return 0;
};

/** Shows the login page until the server says we are logged in. */
export function App() {
  const [auth, setAuth] = useState<AuthStatus | null>(null);
  const check = useCallback(() => {
    api<AuthStatus>("/api/auth/status").then(setAuth).catch(() => setTimeout(check, 3000));
  }, []);
  useEffect(() => {
    check();
    const out = () => setAuth((a) => (a ? { ...a, loggedIn: false } : a));
    addEventListener("aip:logged-out", out);
    return () => removeEventListener("aip:logged-out", out);
  }, []);
  if (!auth) return null;
  if (!auth.loggedIn) return <Login auth={auth} onDone={check} />;
  return <Shell />;
}

function Shell() {
  const [tab, setTab] = useState<Tab>(tabFromHash);
  const [toast, setToast] = useState<{ message: string; kind: "ok" | "error"; action?: ToastAction } | null>(null);
  const [status, setStatus] = useState<Status | null>(null);
  const [counts, setCounts] = useState<Counts | null>(null);

  const notify: Notify = useCallback((message, kind = "ok", action) => {
    setToast({ message, kind, action });
    setTimeout(() => setToast((t) => (t?.message === message ? null : t)), kind === "error" || action ? 8000 : 3000);
  }, []);
  const go = (t: Tab) => {
    if (location.hash.slice(1).split("/")[0] !== t) location.hash = t; // hashchange sets the tab
    setTab(t);
  };
  // Back / Forward buttons and links change the hash.
  useEffect(() => {
    const on = () => setTab(tabFromHash());
    addEventListener("hashchange", on);
    return () => removeEventListener("hashchange", on);
  }, []);
  const refresh = useCallback(() => {
    api<Status>("/api/status").then(setStatus).catch(() => {});
    loadCounts().then(setCounts).catch(() => {});
  }, []);
  useEffect(refresh, [tab]);
  useEffect(() => {
    const t = setInterval(refresh, 60_000);
    return () => clearInterval(t);
  }, []);

  const watermarkEnabled = __FEATURE_WATERMARK__ && status?.features?.watermarkRemoval !== false;
  const visibleMainTabs = MAIN_TABS.filter(([id]) => id !== "watermark" || watermarkEnabled);
  useEffect(() => {
    if (tab === "watermark" && !watermarkEnabled) go("today");
  }, [tab, watermarkEnabled]);

  // Tabs stay mounted (hidden when not shown), so they keep scroll position, loaded pages and typed text.
  const props = (id: Tab) => ({ notify, go, status, counts, refresh, active: tab === id });
  return (
    <div className="app">
      <nav aria-label="Workflow">
        <div className="brand">
          <div className="logo" aria-hidden="true">C</div>
          <div><b>AI Persona</b><span>@melitaceline.mt</span></div>
        </div>
        {visibleMainTabs.map(([id, label]) => {
          const n = badgeOf(id, counts);
          return (
            <button key={id} className={tab === id ? "active" : ""} aria-current={tab === id ? "page" : undefined} onClick={() => go(id)}>
              <Icon name={id} />
              <span className="label">{label}</span>
              {n > 0 && <span className="count" aria-label={`${n} waiting`}>{n}</span>}
            </button>
          );
        })}
        <div className="nav-spacer" />
        <button type="button" className="nav-foot" aria-label="Connections: open Settings" title="Open Settings" onClick={() => go("setup")}>
          <span><i className={"dot " + (status ? (status.meta && !status.metaPausedUntil ? "on" : "off") : "")} />Meta{status?.metaPausedUntil ? " paused" : ""}</span>
          <span><i className={"dot " + (status ? (status.gemini ? "on" : "off") : "")} />Gemini</span>
          <span><i className={"dot " + (status?.autoPublish ? "on" : "")} />Auto-publish {status?.autoPublish ? "on" : "off"}</span>
        </button>
        <button className={"settings" + (tab === "setup" ? " active" : "")} aria-current={tab === "setup" ? "page" : undefined} onClick={() => go("setup")}>
          <Icon name="setup" />
          <span className="label">Settings</span>
        </button>
      </nav>
      <main>
        <div hidden={tab !== "today"}><TodayTab {...props("today")} /></div>
        <div hidden={tab !== "trends"}><TrendsTab {...props("trends")} /></div>
        <div hidden={tab !== "candidates"}><CandidatesTab {...props("candidates")} /></div>
        {watermarkEnabled && <div hidden={tab !== "watermark"}><WatermarkTab {...props("watermark")} /></div>}
        <div hidden={tab !== "publish"}><PublishTab {...props("publish")} /></div>
        <div hidden={tab !== "setup"}><SetupTab {...props("setup")} /></div>
      </main>
      {toast && (
        <div className={"toast " + toast.kind} role="status" aria-live="polite">
          <span>{toast.message}</span>
          {toast.action && (
            <button className="toast-action" onClick={() => { toast.action!.run(); setToast(null); }}>{toast.action.label}</button>
          )}
        </div>
      )}
    </div>
  );
}

export interface TabProps {
  notify: Notify;
  go: (t: Tab) => void;
  status: Status | null;
  counts: Counts | null;
  /** Reloads status and the badges after a change. */
  refresh: () => void;
  /** This tab is the one on screen. Tabs reload their data when they become active. */
  active: boolean;
}
