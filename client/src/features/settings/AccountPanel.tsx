import { Panel } from "@/shared/components/components";
import { api } from "@/shared/api/api";

export function AccountPanel() {
  return (
    <Panel id="account" title="Account">
      <div className="row">
        <span className="muted small">One account only. To change the email or password, run <code>npm run account</code> on the server.</span>
        <span className="grow" />
        <button type="button" className="danger" onClick={async () => { await api("/api/auth/logout", { method: "POST" }); location.reload(); }}>Log out</button>
      </div>
    </Panel>
  );
}
