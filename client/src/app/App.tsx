import { MediaPopupProvider } from "@/shared/components/media-popup";
import { useCallback, useEffect, useState } from "react";
import { api, type AuthStatus, type Status } from "@/shared/api/api";
import { Login } from "./Login";
import { TodayTab } from "@/features/today/TodayTab";
import { TrendsTab } from "@/features/trends/TrendsTab";
import { CandidatesTab } from "@/features/studio/CandidatesTab";
import { WatermarkTab } from "@watermark-tab";
import { PublishTab } from "@/features/publishing/PublishTab";
import { SetupTab } from "@/features/settings/SetupTab";
import { Icon } from "@/shared/components/icons";
import type { Counts, Notify, Tab, TabProps, ToastAction } from "@/shared/types/tab";

export type { Counts, Notify, Tab, TabProps, ToastAction };

const TABS = [
  ["today", "Today"],
  ["trends", "Trends"],
  ["candidates", "Studio"],
  ["watermark", "Watermark"],
  ["publish", "Posts"],
  ["setup", "Settings"],
] as const;
/** The daily workflow in the main menu; Settings sits at the bottom of the menu. */
const MAIN_TABS = TABS.filter(([id]) => id !== "setup");
const isTab = (value: string): value is Tab => TABS.some(([id]) => id === value);
const tabFromHash = (): Tab => {
  const raw = location.hash.slice(1).split("/")[0] ?? ""; // "candidates/<id>" opens one post in Studio
  // Old links: Flow results is part of Studio, History is part of Posts.
  const normalized = raw === "results" ? "candidates" : raw === "history" ? "publish" : raw;
  return isTab(normalized) ? normalized : "today";
};

const loadStatus = () => api<Status & { counts: Counts }>("/api/status");

const badgeOf = (tab: Tab, counts: Counts | null): number => {
  if (!counts) return 0;
  if (tab === "candidates") return counts.needPrompt + counts.needImages + counts.toReview;
  if (tab === "publish") return counts.drafts + counts.failed;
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
    const handleLoggedOut = () => setAuth((current) => (current ? { ...current, loggedIn: false } : current));
    addEventListener("aip:logged-out", handleLoggedOut);
    return () => removeEventListener("aip:logged-out", handleLoggedOut);
  }, []);
  if (!auth) return null;
  if (!auth.loggedIn) return <Login auth={auth} onDone={check} />;
  return <MediaPopupProvider><Shell /></MediaPopupProvider>;
}

function Shell() {
  const [tab, setTab] = useState<Tab>(tabFromHash);
  const [toast, setToast] = useState<{ message: string; kind: "ok" | "error"; action?: ToastAction } | null>(null);
  const [status, setStatus] = useState<Status | null>(null);
  const [counts, setCounts] = useState<Counts | null>(null);

  const notify: Notify = useCallback((message, kind = "ok", action) => {
    setToast({ message, kind, ...(action ? { action } : {}) });
    setTimeout(() => setToast((current) => (current?.message === message ? null : current)), kind === "error" || action ? 8000 : 3000);
  }, []);
  const go = (nextTab: Tab) => {
    if (location.hash.slice(1).split("/")[0] !== nextTab) location.hash = nextTab; // hashchange sets the tab
    setTab(nextTab);
  };
  // Back / Forward buttons and links change the hash.
  useEffect(() => {
    const handleHashChange = () => setTab(tabFromHash());
    addEventListener("hashchange", handleHashChange);
    return () => removeEventListener("hashchange", handleHashChange);
  }, []);
  const refresh = useCallback(() => {
    loadStatus().then((nextStatus) => {
      setStatus(nextStatus);
      setCounts(nextStatus.counts);
    }).catch(() => {});
  }, []);
  useEffect(refresh, []);
  useEffect(() => {
    const handleVisibilityChange = () => { if (!document.hidden) refresh(); };
    document.addEventListener("visibilitychange", handleVisibilityChange);
    return () => document.removeEventListener("visibilitychange", handleVisibilityChange);
  }, []);

  const watermarkAvailable = !status?.features || Boolean(status.features.watermarkGeneralTab || status.features.watermarkCustomAvailable);
  const visibleTabs = watermarkAvailable ? MAIN_TABS : MAIN_TABS.filter(([id]) => id !== "watermark");
  const activeTab: Tab = !watermarkAvailable && tab === "watermark" ? "today" : tab;

  // Tabs stay mounted (hidden when not shown), so they keep scroll position, loaded pages and typed text.
  const props = (tabId: Tab) => ({ notify, go, status, counts, refresh, active: activeTab === tabId });
  return (
    <div className="app">
      <nav aria-label="Workflow">
        <div className="brand">
          <div className="logo" aria-hidden="true">C</div>
          <div><b>AI Persona</b><span>@melitaceline.mt</span></div>
        </div>
        {visibleTabs.map(([id, label]) => {
          const badgeCount = badgeOf(id, counts);
          return (
            <button key={id} className={activeTab === id ? "active" : ""} aria-current={activeTab === id ? "page" : undefined} onClick={() => go(id)}>
              <Icon name={id} />
              <span className="label">{label}</span>
              {badgeCount > 0 && <span className="count" aria-label={`${badgeCount} waiting`}>{badgeCount}</span>}
            </button>
          );
        })}
        <div className="nav-spacer" />
        <button type="button" className="nav-foot" aria-label="Connections: open Settings" title="Open Settings" onClick={() => go("setup")}>
          <span><i className={"dot " + (status ? (status.meta && !status.metaPausedUntil ? "on" : "off") : "")} />Meta{status?.metaPausedUntil ? " PAUSED" : ""}</span>
          <span><i className={"dot " + (status ? (status.gemini ? "on" : "off") : "")} />Gemini</span>
          <span><i className={"dot " + (status?.autoPublish ? "on" : "")} />Auto-publish {status?.autoPublish ? "ON" : "OFF"}</span>
        </button>
        <button className={"settings" + (activeTab === "setup" ? " active" : "")} aria-current={activeTab === "setup" ? "page" : undefined} onClick={() => go("setup")}>
          <Icon name="setup" />
          <span className="label">Settings</span>
        </button>
      </nav>
      <main>
        <div hidden={activeTab !== "today"}><TodayTab {...props("today")} /></div>
        <div hidden={activeTab !== "trends"}><TrendsTab {...props("trends")} /></div>
        <div hidden={activeTab !== "candidates"}><CandidatesTab {...props("candidates")} /></div>
        {watermarkAvailable && <div hidden={activeTab !== "watermark"}><WatermarkTab {...props("watermark")} /></div>}
        <div hidden={activeTab !== "publish"}><PublishTab {...props("publish")} /></div>
        <div hidden={activeTab !== "setup"}><SetupTab {...props("setup")} /></div>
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
