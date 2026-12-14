import { I18N_KEYS, i18n, tr, translateExternalText } from "@/shared/i18n";
import type { State, AuthStatus, Status, Counts, Notify, Tab, TabProps, ToastAction } from "@/shared/types";
import { useTranslation } from "react-i18next";
import { LanguageSelect } from "./language-select";
import { MediaPopupProvider, Icon } from "@/shared/components";
import { useCallback, useEffect, useState } from "react";
import { api, queryClient } from "@/shared/api";
import { Login } from "./login";
import { TodayTab } from "@/features/today";
import { TrendsTab } from "@/features/trends";
import { CandidatesTab } from "@/features/studio";
import { WatermarkTab } from "@watermark-tab";
import { PublishTab } from "@/features/publishing";
import { SetupTab } from "@/features/settings";

export type { Counts, Notify, Tab, TabProps, ToastAction };

type NavigationTab = readonly [Tab, I18N_KEYS.TranslationKey];
const TABS: readonly NavigationTab[] = [
  ["today", I18N_KEYS.TODAY],
  ["trends", I18N_KEYS.TRENDS],
  ["candidates", I18N_KEYS.STUDIO],
  ["watermark", I18N_KEYS.WATERMARK],
  ["publish", I18N_KEYS.POSTS],
  ["setup", I18N_KEYS.SETTINGS],
] as const;
/** The daily workflow in the main menu; Settings sits at the bottom of the menu. */
const MAIN_TABS: NavigationTab[] = TABS.filter(([id]) => id !== "setup");
const isTab: (value: string) => value is Tab = (value: string): value is Tab => TABS.some(([id]) => id === value);
const tabFromHash: () => Tab = (): Tab => {
  const raw: string = location.hash.slice(1).split("/")[0] ?? ""; // "candidates/<id>" opens one post in Studio
  // Old links: Flow results is part of Studio, History is part of Posts.
  const normalized: string = raw === "results" ? "candidates" : raw === "history" ? "publish" : raw;
  return isTab(normalized) ? normalized : "today";
};

const loadStatus: () => Promise<Status & { counts: Counts }> = () => api<Status & { counts: Counts }>("/api/status");

const badgeOf: (tab: Tab, counts: Counts | null) => number = (tab: Tab, counts: Counts | null): number => {
  if (!counts) return 0;
  if (tab === "candidates") return counts.needPrompt + counts.needImages + counts.toReview;
  if (tab === "publish") return counts.drafts + counts.failed;
  return 0;
};

/** Shows the login page until the server says we are logged in. */
export function App() {
  useTranslation(undefined, { i18n });
  const [auth, setAuth]: State<AuthStatus | null> = useState<AuthStatus | null>(null);
  const check: () => void = useCallback(() => {
    api<AuthStatus>("/api/auth/status")
      .then(setAuth)
      .catch(() => setTimeout(check, 3000));
  }, []);
  useEffect(() => {
    check();
    const handleLoggedOut: () => void = () => {
      queryClient.clear();
      setAuth((current) => (current ? { ...current, loggedIn: false } : current));
    };
    addEventListener("aip:logged-out", handleLoggedOut);
    return () => removeEventListener("aip:logged-out", handleLoggedOut);
  }, []);
  if (!auth) return null;
  if (!auth.loggedIn) return <Login auth={auth} onDone={check} />;
  return (
    <MediaPopupProvider>
      <Shell />
    </MediaPopupProvider>
  );
}

function Shell() {
  const [tab, setTab]: State<Tab> = useState<Tab>(tabFromHash);
  const [toast, setToast]: State<{ message: string; kind: "ok" | "error"; action?: ToastAction } | null> = useState<{
    message: string;
    kind: "ok" | "error";
    action?: ToastAction;
  } | null>(null);
  const [status, setStatus]: State<Status | null> = useState<Status | null>(null);
  const [counts, setCounts]: State<Counts | null> = useState<Counts | null>(null);

  const notify: Notify = useCallback((message, kind = "ok", action) => {
    setToast({ message, kind, ...(action ? { action } : {}) });
    setTimeout(
      () => setToast((current) => (current?.message === message ? null : current)),
      kind === "error" || action ? 8000 : 3000,
    );
  }, []);
  const go: (nextTab: Tab) => void = (nextTab: Tab) => {
    if (location.hash.slice(1).split("/")[0] !== nextTab) location.hash = nextTab; // hashchange sets the tab
    setTab(nextTab);
  };
  // Back / Forward buttons and links change the hash.
  useEffect(() => {
    const handleHashChange: () => void = () => setTab(tabFromHash());
    addEventListener("hashchange", handleHashChange);
    return () => removeEventListener("hashchange", handleHashChange);
  }, []);
  const refresh: () => void = useCallback(() => {
    loadStatus()
      .then((nextStatus) => {
        setStatus(nextStatus);
        setCounts(nextStatus.counts);
      })
      .catch(() => {});
  }, []);
  useEffect(refresh, []);
  useEffect(() => {
    const handleVisibilityChange: () => void = () => {
      if (!document.hidden) refresh();
    };
    document.addEventListener("visibilitychange", handleVisibilityChange);
    return () => document.removeEventListener("visibilitychange", handleVisibilityChange);
  }, []);

  const watermarkAvailable: boolean =
    !status?.features || Boolean(status.features.watermarkGeneralTab || status.features.watermarkCustomAvailable);
  const visibleTabs: NavigationTab[] = watermarkAvailable ? MAIN_TABS : MAIN_TABS.filter(([id]) => id !== "watermark");
  const activeTab: Tab = !watermarkAvailable && tab === "watermark" ? "today" : tab;

  // Tabs stay mounted (hidden when not shown), so they keep scroll position, loaded pages and typed text.
  const props: (tabId: Tab) => {
    notify: Notify;
    go: (nextTab: Tab) => void;
    status: Status | null;
    counts: Counts | null;
    refresh: () => void;
    active: boolean;
  } = (tabId: Tab) => ({ notify, go, status, counts, refresh, active: activeTab === tabId });
  return (
    <div className="app">
      <nav aria-label={tr(I18N_KEYS.WORKFLOW)}>
        <div className="brand">
          <div className="logo" aria-hidden="true">
            C
          </div>
          <div>
            <b>{tr(I18N_KEYS.AI_PERSONA)}</b>
            <span>@melitaceline.mt</span>
          </div>
        </div>
        {visibleTabs.map(([id, label]) => {
          const badgeCount: number = badgeOf(id, counts);
          return (
            <button
              key={id}
              className={activeTab === id ? "active" : ""}
              aria-current={activeTab === id ? "page" : undefined}
              onClick={() => go(id)}
            >
              <Icon name={id} />
              <span className="label">{tr(label)}</span>
              {badgeCount > 0 && (
                <span className="count" aria-label={tr(I18N_KEYS.VALUE1_WAITING, { value1: badgeCount })}>
                  {badgeCount}
                </span>
              )}
            </button>
          );
        })}
        <div className="nav-spacer" />
        <button
          type="button"
          className="nav-foot"
          aria-label={tr(I18N_KEYS.CONNECTIONS_OPEN_SETTINGS)}
          title={tr(I18N_KEYS.OPEN_SETTINGS)}
          onClick={() => go("setup")}
        >
          <span>
            <i className={"dot " + (status ? (status.meta && !status.metaPausedUntil ? "on" : "off") : "")} />
            {tr(I18N_KEYS.META)}
            {status?.metaPausedUntil ? " " + tr(I18N_KEYS.PAUSED_UPPERCASE) : ""}
          </span>
          <span>
            <i className={"dot " + (status ? (status.gemini ? "on" : "off") : "")} />
            {tr(I18N_KEYS.GEMINI)}
          </span>
          <span>
            <i className={"dot " + (status?.autoPublish ? "on" : "")} />
            {tr(I18N_KEYS.AUTO_PUBLISH)}{" "}
            {status?.autoPublish ? tr(I18N_KEYS.ON_UPPERCASE) : tr(I18N_KEYS.OFF_UPPERCASE)}
          </span>
        </button>
        <button
          className={"settings" + (activeTab === "setup" ? " " + "active" : "")}
          aria-current={activeTab === "setup" ? "page" : undefined}
          onClick={() => go("setup")}
        >
          <Icon name="setup" />
          <span className="label">{tr(I18N_KEYS.SETTINGS)}</span>
        </button>
        <LanguageSelect />
      </nav>
      <main>
        <div hidden={activeTab !== "today"}>
          <TodayTab {...props("today")} />
        </div>
        <div hidden={activeTab !== "trends"}>
          <TrendsTab {...props("trends")} />
        </div>
        <div hidden={activeTab !== "candidates"}>
          <CandidatesTab {...props("candidates")} />
        </div>
        {watermarkAvailable && (
          <div hidden={activeTab !== "watermark"}>
            <WatermarkTab {...props("watermark")} />
          </div>
        )}
        <div hidden={activeTab !== "publish"}>
          <PublishTab {...props("publish")} />
        </div>
        <div hidden={activeTab !== "setup"}>
          <SetupTab {...props("setup")} />
        </div>
      </main>
      {toast && (
        <div className={"toast " + toast.kind} role="status" aria-live="polite">
          <span>{translateExternalText(toast.message)}</span>
          {toast.action && (
            <button
              className="toast-action"
              onClick={() => {
                toast.action!.run();
                setToast(null);
              }}
            >
              {tr(toast.action.label)}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
