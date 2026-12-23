import classes from "@/features/settings/styles/classes";
import { I18N_KEYS, tr, type TranslationKey } from "@/shared/i18n";
import type { LimitItem, State, TabProps } from "@/shared/types";
import { useEffect, useId, useState, type JSX } from "react";
import { limitItems } from "@/shared/utils";
import { LimitRow, PageHeader, Surface, TabList } from "@/shared/components";
import { AccountPanel } from "./account-panel";
import { FeaturesPanel } from "./features-panel";
import { IntegrationsPanel } from "./integrations-panel";
import { LogsPanel } from "./logs-panel";
import { PersonasPanel } from "./personas-panel";
import { StoragePanel } from "./storage-panel";
import { TrendSettings } from "./trend-settings";
import { TuningPanel } from "./tuning-panel";

type Section = "connections" | "trends" | "app" | "storage" | "account";

const SECTIONS: readonly { id: Section; label: TranslationKey }[] = [
  { id: "connections", label: I18N_KEYS.CONNECTIONS },
  { id: "trends", label: I18N_KEYS.TRENDS },
  { id: "app", label: I18N_KEYS.APP_SETTINGS },
  { id: "storage", label: I18N_KEYS.STORAGE },
  { id: "account", label: I18N_KEYS.PERSONAS_ACCOUNT },
];

/** "#setup/trends" opens one section, a plain "#setup" the first one; null when another tab is open. */
function sectionFromHash(): Section | null {
  const [tab, id] = location.hash.slice(1).split("/");
  if (tab !== "setup") return null;
  return SECTIONS.find((section) => section.id === id)?.id ?? "connections";
}

/** Settings, one group at a time. Groups stay mounted, so typed text is kept while looking at another one. */
export function SetupTab(props: TabProps): JSX.Element {
  const { status, active } = props;
  const id: string = useId();
  const [section, setSection]: State<Section> = useState<Section>(() => sectionFromHash() ?? "connections");
  useEffect(() => {
    const handleHashChange: () => void = () => setSection((current) => sectionFromHash() ?? current);
    addEventListener("hashchange", handleHashChange);
    return () => removeEventListener("hashchange", handleHashChange);
  }, []);
  const open: (next: Section) => void = (next) => {
    location.hash = "setup/" + next; // Back returns to the section before
    setSection(next);
  };
  const appItems: LimitItem[] = status
    ? limitItems(status).filter((item) => !item.service && !item.feature && item.name !== tr(I18N_KEYS.HASHTAGS))
    : [];
  const content: Record<Section, (shown: boolean) => JSX.Element> = {
    connections: (shown) => (
      <>
        <IntegrationsPanel {...props} active={shown} />
        <FeaturesPanel {...props} />
      </>
    ),
    trends: (shown) => <TrendSettings {...props} active={shown} />,
    app: (shown) => (
      <>
        {appItems.length > 0 && (
          <Surface className={classes.appStatus}>
            {appItems.map((item) => (
              <LimitRow key={item.name} item={item} detailed />
            ))}
          </Surface>
        )}
        <TuningPanel {...props} group="ai" active={shown} />
        <LogsPanel {...props} active={shown} />
      </>
    ),
    storage: (shown) => <StoragePanel {...props} active={shown} />,
    account: (shown) => (
      <>
        <PersonasPanel {...props} active={shown} />
        <AccountPanel {...props} active={shown} />
      </>
    ),
  };
  return (
    <section className={classes.settings}>
      <PageHeader title={tr(I18N_KEYS.SETTINGS)} description={tr(I18N_KEYS.CONNECT_SERVICES_CHOOSE_WHAT)} />
      <TabList
        id={id}
        label={tr(I18N_KEYS.SETTINGS_SECTIONS)}
        options={SECTIONS.map(({ id: value, label }) => ({ value, label: tr(label) }))}
        value={section}
        onChange={open}
      />
      {SECTIONS.map(({ id: value }) => (
        <div
          key={value}
          id={`${id}-${value}-panel`}
          role="tabpanel"
          aria-labelledby={`${id}-${value}-tab`}
          hidden={section !== value}
        >
          {content[value](active && section === value)}
        </div>
      ))}
    </section>
  );
}
