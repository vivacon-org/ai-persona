import classes from "@/features/settings/styles/classes";
import { joinClasses } from "@/shared/styles/join-classes";
import { I18N_KEYS, tr } from "@/shared/i18n";
import { Panel, Button } from "@/shared/components";
import { api } from "@/shared/api";
import type { JSX } from "react";

export function AccountPanel(): JSX.Element {
  return (
    <Panel id="account" title={tr(I18N_KEYS.ACCOUNT)}>
      <div className={classes.row}>
        <span className={joinClasses(classes.muted, classes.small)}>
          {tr(I18N_KEYS.ONE_ACCOUNT_ONLY_CHANGE)} <code>npm run account</code> {tr(I18N_KEYS.ON_THE_SERVER)}
        </span>
        <span className={classes.grow} />
        <Button
          type="button"
          variant="danger"
          onClick={async () => {
            await api("/api/auth/logout", { method: "POST" });
            location.reload();
          }}
        >
          {tr(I18N_KEYS.LOG_OUT)}
        </Button>
      </div>
    </Panel>
  );
}
