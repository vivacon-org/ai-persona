import { I18N_KEYS, tr } from "@/shared/i18n";
import { Panel, Button } from "@/shared/components";
import { api } from "@/shared/api";

export function AccountPanel() {
  return (
    <Panel id="account" title={tr(I18N_KEYS.ACCOUNT)}>
      <div className="row">
        <span className="muted small">
          {tr(I18N_KEYS.ONE_ACCOUNT_ONLY_CHANGE)} <code>npm run account</code> {tr(I18N_KEYS.ON_THE_SERVER)}
        </span>
        <span className="grow" />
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
