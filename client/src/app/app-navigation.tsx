import classes from "./classes";
import { joinClasses } from "@/shared/styles/join-classes";
import { useState, type JSX } from "react";
import { Button, Icon, IconButton, NotificationBadge } from "@/shared/components";
import { I18N_KEYS, tr, type TranslationKey } from "@/shared/i18n";
import type { Counts, Notify, Persona, Service, State, Status, Tab } from "@/shared/types";
import { shortName } from "@/shared/utils";
import { LanguageSelect } from "./language-select";
import { PersonaSelect } from "./persona-select";
import { ThemeSelect } from "./theme-select";

const WORKFLOW_TABS: readonly (readonly [Tab, TranslationKey])[] = [
  ["today", I18N_KEYS.TODAY],
  ["autopilot", I18N_KEYS.CALENDAR],
  ["persona", I18N_KEYS.PERSONA],
  ["trends", I18N_KEYS.TRENDS],
  ["candidates", I18N_KEYS.STUDIO],
  ["watermark", I18N_KEYS.WATERMARK],
  ["publish", I18N_KEYS.POSTS],
  ["inbox", I18N_KEYS.INBOX],
  ["earn", I18N_KEYS.EARN],
];

export function isNavigationTab(value: string): value is Tab {
  return value === "setup" || WORKFLOW_TABS.some(([id]) => id === value);
}

function badgeOf(tab: Tab, counts: Counts | null): number {
  if (!counts) return 0;
  if (tab === "autopilot") return counts.toApprove;
  if (tab === "candidates") return counts.needPrompt + counts.needImages + counts.toReview;
  if (tab === "publish") return counts.failed;
  if (tab === "inbox") return counts.inbox;
  return 0;
}

function NavigationItem({
  tab,
  label,
  active,
  count = 0,
  onClick,
}: {
  tab: Tab;
  label: string;
  active: boolean;
  count?: number;
  onClick: () => void;
}) {
  return (
    <Button className={active ? classes.active : ""} aria-current={active ? "page" : undefined} onClick={onClick}>
      <Icon name={tab} />
      <span className={classes.label}>{label}</span>
      {count > 0 && (
        <NotificationBadge label={tr(I18N_KEYS.VALUE1_WAITING, { value1: count })}>{count}</NotificationBadge>
      )}
    </Button>
  );
}

export function AppNavigation({
  activeTab,
  go,
  personas,
  notify,
  status,
  counts,
  watermarkAvailable,
}: {
  activeTab: Tab;
  go: (tab: Tab) => void;
  personas: Persona[];
  notify: Notify;
  status: Status | null;
  counts: Counts | null;
  watermarkAvailable: boolean;
}): JSX.Element {
  const [collapsed, setCollapsed]: State<boolean> = useState(false);
  const toggleLabel: string = tr(collapsed ? I18N_KEYS.EXPAND_SIDEBAR : I18N_KEYS.COLLAPSE_SIDEBAR);
  const connected: Service[] = status?.services.filter((service) => service.connected) ?? [];
  const visibleTabs: readonly (readonly [Tab, TranslationKey])[] = watermarkAvailable
    ? WORKFLOW_TABS
    : WORKFLOW_TABS.filter(([id]) => id !== "watermark");

  return (
    <nav
      className={joinClasses(classes.appNav, collapsed ? classes.collapsed : "")}
      aria-label={tr(I18N_KEYS.WORKFLOW)}
    >
      <div className={classes.brand}>
        <img className={classes.logo} src="/ai-persona-logo.png" alt="" />
        <div>
          <b>{tr(I18N_KEYS.AI_PERSONA)}</b>
          {personas.length === 1 && <span>{personas[0]?.name}</span>}
        </div>
        <IconButton
          size="sm"
          className={classes.sidebarToggle}
          aria-expanded={!collapsed}
          aria-label={toggleLabel}
          title={toggleLabel}
          onClick={() => setCollapsed((current) => !current)}
        >
          <Icon name="sidebar-collapse" size={16} />
        </IconButton>
      </div>
      <PersonaSelect personas={personas} notify={notify} />
      <div className={classes.navItems}>
        {visibleTabs.map(([id, label]) => (
          <NavigationItem
            key={id}
            tab={id}
            label={tr(label)}
            active={activeTab === id}
            count={badgeOf(id, counts)}
            onClick={() => go(id)}
          />
        ))}
        <div className={classes.navSpacer} />
        <Button
          className={classes.navFoot}
          aria-label={tr(I18N_KEYS.CONNECTIONS_OPEN_SETTINGS)}
          title={tr(I18N_KEYS.OPEN_SETTINGS)}
          onClick={() => go("setup")}
        >
          {connected.map((service) => (
            <span key={service.id}>
              <i className={joinClasses(classes.dot, service.usage?.pausedUntil ? classes.off : classes.on)} />
              {shortName(service.name)}
              {service.usage?.pausedUntil ? " " + tr(I18N_KEYS.PAUSED_UPPERCASE) : ""}
            </span>
          ))}
          {status && connected.length === 0 && (
            <span>
              <i className={classes.dot} />
              {tr(I18N_KEYS.SERVICES_CONNECTED, { value1: 0, value2: status.services.length })}
            </span>
          )}
          <span>
            <i className={joinClasses(classes.dot, status?.autoPublish ? classes.on : "")} />
            {tr(I18N_KEYS.AUTO_PUBLISH)}{" "}
            {status?.autoPublish ? tr(I18N_KEYS.ON_UPPERCASE) : tr(I18N_KEYS.OFF_UPPERCASE)}
          </span>
        </Button>
        <NavigationItem
          tab="setup"
          label={tr(I18N_KEYS.SETTINGS)}
          active={activeTab === "setup"}
          onClick={() => go("setup")}
        />
      </div>
      <div className={classes.navPreferences}>
        <LanguageSelect />
        <ThemeSelect />
      </div>
    </nav>
  );
}
