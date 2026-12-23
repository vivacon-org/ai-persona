import type { JSX } from "react";
import { I18N_KEYS, tr } from "@/shared/i18n";
import classes from "@/shared/styles/classes";
import { joinClasses } from "@/shared/styles/join-classes";
import { Button } from "./button";
import { Icon } from "./icons";

/** The one Refresh button of the app. Show a RefreshBar with the same `refreshing` next to what it reloads. */
export function RefreshButton({
  refreshing,
  disabled = false,
  title,
  onClick,
}: {
  refreshing: boolean;
  disabled?: boolean;
  /** Says what is refreshed where the page does not make that clear. */
  title?: string;
  onClick: () => void;
}): JSX.Element {
  return (
    <Button
      className={joinClasses(classes.refreshButton, refreshing && classes.refreshing)}
      disabled={disabled || refreshing}
      title={title}
      onClick={onClick}
    >
      <Icon name="refresh" size={15} />
      {tr(refreshing ? I18N_KEYS.REFRESHING : I18N_KEYS.REFRESH)}
    </Button>
  );
}
