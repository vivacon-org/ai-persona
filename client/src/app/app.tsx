import classes from "@/shared/styles/classes";
import { joinClasses } from "@/shared/styles/join-classes";
import { i18n, tr, translateExternalText } from "@/shared/i18n";
import type { State, AuthStatus, Status, Counts, Notify, Tab, TabProps, ToastAction } from "@/shared/types";
import { useTranslation } from "react-i18next";
import { AppNavigation, isNavigationTab } from "./app-navigation";
import { MediaPopupProvider, Button, StatusMessage } from "@/shared/components";
import { lazy, Suspense, useCallback, useEffect, useState, type JSX } from "react";
import { api, queryClient } from "@/shared/api";
import { Login, ResetPassword } from "./login";
import { TodayTab } from "@/features/today";

const TrendsTab: React.LazyExoticComponent<(props: TabProps) => React.JSX.Element> = lazy(() =>
  import("@/features/trends").then((m) => ({ default: m.TrendsTab })),
);
const PersonaTab: React.LazyExoticComponent<(props: TabProps) => React.JSX.Element> = lazy(() =>
  import("@/features/persona").then((m) => ({ default: m.PersonaTab })),
);
const CandidatesTab: React.LazyExoticComponent<(props: TabProps) => React.JSX.Element> = lazy(() =>
  import("@/features/studio").then((m) => ({ default: m.CandidatesTab })),
);
const PublishTab: React.LazyExoticComponent<(props: TabProps) => React.JSX.Element> = lazy(() =>
  import("@/features/publishing").then((m) => ({ default: m.PublishTab })),
);
const InboxTab: React.LazyExoticComponent<(props: TabProps) => React.JSX.Element> = lazy(() =>
  import("@/features/inbox").then((m) => ({ default: m.InboxTab })),
);
const WatermarkTab: React.LazyExoticComponent<(props: TabProps) => React.JSX.Element> = lazy(() =>
  import("@watermark-tab").then((m) => ({ default: m.WatermarkTab })),
);
const SetupTab: React.LazyExoticComponent<(props: TabProps) => React.JSX.Element> = lazy(() =>
  import("@/features/settings").then((m) => ({ default: m.SetupTab })),
);

export type { Counts, Notify, Tab, TabProps, ToastAction };

const tabFromHash: () => Tab = (): Tab => {
  const raw: string = location.hash.slice(1).split("/")[0] ?? ""; // "candidates/<id>" opens one post in Studio
  // Old links: Flow results is part of Studio, History and Dashboard are part of Posts.
  const normalized: string =
    raw === "results"
      ? "candidates"
      : raw === "history" || raw === "analytics" || raw === "dashboard"
        ? "publish"
        : raw;
  return isNavigationTab(normalized) ? normalized : "today";
};

const loadStatus: () => Promise<Status & { counts: Counts }> = () => api<Status & { counts: Counts }>("/api/status");

const RESET_PREFIX: string = "#reset-password/";

/** The token of a password reset link (#reset-password/<token>), or null. */
const resetTokenFromHash: () => string | null = (): string | null =>
  location.hash.startsWith(RESET_PREFIX) ? decodeURIComponent(location.hash.slice(RESET_PREFIX.length)) : null;

/** Shows the login page until the server says we are logged in (or the reset page of an emailed link). */
export function App(): JSX.Element | null {
  useTranslation(undefined, { i18n });
  const [auth, setAuth]: State<AuthStatus | null> = useState<AuthStatus | null>(null);
  const [resetToken, setResetToken]: State<string | null> = useState<string | null>(resetTokenFromHash);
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
  if (resetToken)
    return (
      <ResetPassword
        token={resetToken}
        onDone={() => {
          history.replaceState(null, "", location.pathname);
          setResetToken(null);
          check();
        }}
      />
    );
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
  const [visited, setVisited]: State<Set<Tab>> = useState<Set<Tab>>(() => new Set([tab]));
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
  const activeTab: Tab = !watermarkAvailable && tab === "watermark" ? "today" : tab;

  useEffect(() => {
    setVisited((current) => (current.has(activeTab) ? current : new Set(current).add(activeTab)));
  }, [activeTab]);

  // Tabs mount on first visit (so lazy chunks only load when needed), then stay mounted
  // (hidden when not shown) to keep scroll position, loaded pages, and typed text.
  const props: (tabId: Tab) => TabProps = (tabId: Tab) => ({
    notify,
    go,
    status,
    counts,
    refresh,
    active: activeTab === tabId,
  });
  return (
    <div className={classes.app}>
      <AppNavigation
        activeTab={activeTab}
        go={go}
        status={status}
        counts={counts}
        watermarkAvailable={watermarkAvailable}
      />
      <main>
        <div hidden={activeTab !== "today"}>
          <TodayTab {...props("today")} />
        </div>
        {visited.has("trends") && (
          <div hidden={activeTab !== "trends"}>
            <Suspense fallback={<StatusMessage tone="loading" />}>
              <TrendsTab {...props("trends")} />
            </Suspense>
          </div>
        )}
        {visited.has("persona") && (
          <div hidden={activeTab !== "persona"}>
            <Suspense fallback={<StatusMessage tone="loading" />}>
              <PersonaTab {...props("persona")} />
            </Suspense>
          </div>
        )}
        {visited.has("candidates") && (
          <div hidden={activeTab !== "candidates"}>
            <Suspense fallback={<StatusMessage tone="loading" />}>
              <CandidatesTab {...props("candidates")} />
            </Suspense>
          </div>
        )}
        {watermarkAvailable && visited.has("watermark") && (
          <div hidden={activeTab !== "watermark"}>
            <Suspense fallback={<StatusMessage tone="loading" />}>
              <WatermarkTab {...props("watermark")} />
            </Suspense>
          </div>
        )}
        {visited.has("publish") && (
          <div hidden={activeTab !== "publish"}>
            <Suspense fallback={<StatusMessage tone="loading" />}>
              <PublishTab {...props("publish")} />
            </Suspense>
          </div>
        )}
        {visited.has("inbox") && (
          <div hidden={activeTab !== "inbox"}>
            <Suspense fallback={<StatusMessage tone="loading" />}>
              <InboxTab {...props("inbox")} />
            </Suspense>
          </div>
        )}
        {visited.has("setup") && (
          <div hidden={activeTab !== "setup"}>
            <Suspense fallback={<StatusMessage tone="loading" />}>
              <SetupTab {...props("setup")} />
            </Suspense>
          </div>
        )}
      </main>
      {toast && (
        <div className={joinClasses(classes.toast, classes[toast.kind])} role="status" aria-live="polite">
          <span>{translateExternalText(toast.message)}</span>
          {toast.action && (
            <Button
              className={classes.toastAction}
              onClick={() => {
                toast.action!.run();
                setToast(null);
              }}
            >
              {tr(toast.action.label)}
            </Button>
          )}
        </div>
      )}
    </div>
  );
}
