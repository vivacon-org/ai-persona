import type { StudioWatermarkProps, StudioWatermarkSlot } from "@/shared/types/studio-watermark";
import classes from "@/shared/styles/classes";
import { joinClasses } from "@/shared/styles/join-classes";
import { I18N_KEYS, i18n, tr, translateExternalText } from "@/shared/i18n";
import type { State, AuthStatus, Persona, Status, Counts, Notify, Tab, TabProps, ToastAction } from "@/shared/types";
import { useTranslation } from "react-i18next";
import { AppNavigation, isNavigationTab } from "./app-navigation";
import { MediaPopupProvider, Button, StatusMessage } from "@/shared/components";
import { lazy, Suspense, useCallback, useEffect, useState, type JSX } from "react";
import {
  api,
  openPersona,
  PERSONA_CHANGED_EVENT,
  PERSONAS_EVENT,
  personaToName,
  queryClient,
  showPersona,
} from "@/shared/api";
import { PersonaChanged } from "./persona-changed";
import { Login, ResetPassword } from "./login";
import { TodayTab } from "@/features/today";

const AutopilotTab: React.LazyExoticComponent<(props: TabProps) => React.JSX.Element> = lazy(() =>
  import("@/features/autopilot").then((m) => ({ default: m.AutopilotTab })),
);
const TrendsTab: React.LazyExoticComponent<(props: TabProps) => React.JSX.Element> = lazy(() =>
  import("@/features/trends").then((m) => ({ default: m.TrendsTab })),
);
const PersonaTab: React.LazyExoticComponent<(props: TabProps) => React.JSX.Element> = lazy(() =>
  import("@/features/persona").then((m) => ({ default: m.PersonaTab })),
);
const StudioWatermark: React.LazyExoticComponent<React.ComponentType<StudioWatermarkProps>> = lazy(() =>
  import("@watermark-tab").then((m) => ({ default: m.StudioWatermark })),
);
const CandidatesTab: React.LazyExoticComponent<(props: TabProps & StudioWatermarkSlot) => React.JSX.Element> = lazy(
  () => import("@/features/studio").then((m) => ({ default: m.CandidatesTab })),
);
const PublishTab: React.LazyExoticComponent<(props: TabProps) => React.JSX.Element> = lazy(() =>
  import("@/features/publishing").then((m) => ({ default: m.PublishTab })),
);
const InboxTab: React.LazyExoticComponent<(props: TabProps) => React.JSX.Element> = lazy(() =>
  import("@/features/inbox").then((m) => ({ default: m.InboxTab })),
);
const EarnTab: React.LazyExoticComponent<(props: TabProps) => React.JSX.Element> = lazy(() =>
  import("@/features/earn").then((m) => ({ default: m.EarnTab })),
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
  /** Set when another tab opened a different persona than this page shows. */
  const [opened, setOpened]: State<Persona | null> = useState<Persona | null>(null);
  const [resetToken, setResetToken]: State<string | null> = useState<string | null>(resetTokenFromHash);
  const check: () => void = useCallback(() => {
    api<AuthStatus>("/api/auth/status")
      .then((next) => {
        showPersona(next);
        setAuth(next);
      })
      .catch(() => setTimeout(check, 3000));
  }, []);
  useEffect(() => {
    check();
    // A refused request: the session ended, or another tab opened a different persona (which replaces the session).
    const handleRefused: () => void = () =>
      void api<AuthStatus>("/api/auth/status").then(
        (now) => {
          if (!now.loggedIn) {
            queryClient.clear();
            showPersona(now);
            setOpened(null);
            return setAuth(now);
          }
          const other: Persona | undefined = now.personas.find((persona) => persona.id === now.personaId);
          setOpened(other && other.id !== openPersona()?.id ? other : null);
        },
        () => {},
      );
    addEventListener("aip:logged-out", handleRefused);
    addEventListener(PERSONA_CHANGED_EVENT, handleRefused);
    addEventListener(PERSONAS_EVENT, check);
    return () => {
      removeEventListener("aip:logged-out", handleRefused);
      removeEventListener(PERSONA_CHANGED_EVENT, handleRefused);
      removeEventListener(PERSONAS_EVENT, check);
    };
  }, []);
  // Two tabs with two personas: the title tells them apart.
  const titleName: string | null = auth ? personaToName() : null;
  useEffect(() => {
    document.title = (titleName ? titleName + " · " : "") + tr(I18N_KEYS.AI_PERSONA);
  }, [titleName, i18n.language]);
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
  const shown: Persona | null = openPersona();
  return (
    <MediaPopupProvider>
      <Shell personas={auth.personas} refused={opened !== null} />
      {opened && shown && <PersonaChanged shown={shown} opened={opened} onKept={() => setOpened(null)} />}
    </MediaPopupProvider>
  );
}

function Shell({ personas, refused }: { personas: Persona[]; refused: boolean }) {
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
        personas={personas}
        notify={notify}
        status={status}
        counts={counts}
        watermarkAvailable={watermarkAvailable}
      />
      <main>
        <div hidden={activeTab !== "today"}>
          <TodayTab {...props("today")} />
        </div>
        {visited.has("autopilot") && (
          <div hidden={activeTab !== "autopilot"}>
            <Suspense fallback={<StatusMessage tone="loading" />}>
              <AutopilotTab {...props("autopilot")} />
            </Suspense>
          </div>
        )}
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
              <CandidatesTab
                {...props("candidates")}
                renderWatermark={
                  watermarkAvailable && status?.features
                    ? (target) => (
                        <Suspense key={target.file} fallback={<StatusMessage tone="loading" />}>
                          <StudioWatermark {...target} notify={notify} features={status.features ?? {}} />
                        </Suspense>
                      )
                    : undefined
                }
              />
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
        {visited.has("earn") && (
          <div hidden={activeTab !== "earn"}>
            <Suspense fallback={<StatusMessage tone="loading" />}>
              <EarnTab {...props("earn")} />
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
      {/* The dialog over the page already says why a request was refused. */}
      {toast && !refused && (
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
