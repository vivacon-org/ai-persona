import classes from "@/features/today/styles/classes";
import { joinClasses } from "@/shared/styles/join-classes";
import type { JSX } from "react";
import { Button, LimitRow, Surface } from "@/shared/components";
import { I18N_KEYS, tr } from "@/shared/i18n";
import type { LimitItem, Status, TabProps } from "@/shared/types";
import { limitItems } from "@/shared/utils";

/** The limits that are nearly used up, or that all is fine. */
export function LimitsCard({ status, go }: { status: Status; go: TabProps["go"] }): JSX.Element {
  const items: LimitItem[] = limitItems(status);
  const alerts: LimitItem[] = items.filter((item) => item.level !== "ok");
  return (
    <Surface>
      <h2>{tr(I18N_KEYS.LIMITS)}</h2>
      {alerts.length ? (
        alerts.map((item) => <LimitRow key={item.name} item={item} />)
      ) : (
        <>
          <p className={classes.okLine}>{tr(I18N_KEYS.ALL_FINE)}</p>
          <p className={joinClasses(classes.small, classes.muted)}>
            {items
              .filter((item) => item.max)
              .map((item) => `${item.short} ${item.used}${item.unit ?? ""}/${item.max}${item.unit ?? ""}`)
              .join(" · ")}
          </p>
        </>
      )}
      <Button variant="link" className={classes.small} onClick={() => go("setup")}>
        {tr(alerts.length ? I18N_KEYS.ALL_CONNECTIONS_AND_LIMITS : I18N_KEYS.DETAILS_IN_SETTINGS)}
      </Button>
    </Surface>
  );
}
