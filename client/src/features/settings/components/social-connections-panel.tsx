import { useEffect } from "react";
import { api } from "@/shared/api";
import { Badge, Button, Panel, StatusMessage } from "@/shared/components";
import { useApiView, useBusy } from "@/shared/hooks";
import { I18N_KEYS, tr, type TranslationKey } from "@/shared/i18n";
import type { TabProps } from "@/shared/types";
import classes from "../styles/classes";

type Connection = {
  provider: "youtube" | "tiktok";
  callbackUrl: string | null;
  configured: boolean;
  tokenConfigured: boolean;
  canRemove: boolean;
  account: { id: string; name: string } | null;
};

const path: string = "/api/connections";
const outcomeMessages: ReadonlyMap<string, TranslationKey> = new Map([
  ["linked", I18N_KEYS.SOCIAL_ACCOUNT_LINKED],
  ["expired", I18N_KEYS.SOCIAL_SIGN_IN_EXPIRED],
  ["denied", I18N_KEYS.SOCIAL_ACCESS_NOT_GRANTED],
  ["no-channel", I18N_KEYS.SOCIAL_NO_YOUTUBE_CHANNEL],
  ["failed", I18N_KEYS.SOCIAL_LINK_FAILED],
]);

export function SocialConnectionsPanel({ active, notify }: Pick<TabProps, "active" | "notify">) {
  const { data, refetch, isPending }: ReturnType<typeof useApiView<Connection[]>> = useApiView<Connection[]>(
    path,
    active,
    notify,
  );
  const [busy, run]: ReturnType<typeof useBusy> = useBusy();

  useEffect(() => {
    if (!active) return;
    const url: URL = new URL(location.href);
    const outcome: string = url.searchParams.get("connection") ?? "";
    const message: TranslationKey | undefined = outcomeMessages.get(outcome);
    if (!message) return;
    url.searchParams.delete("connection");
    history.replaceState(history.state, "", url.href);
    notify(tr(message), outcome === "linked" ? "ok" : "error");
  }, [active, notify]);

  return (
    <Panel id="social-connections" title={tr(I18N_KEYS.SOCIAL_ACCOUNTS)}>
      {isPending && <StatusMessage tone="loading" />}
      {data?.map(({ provider, account, configured, callbackUrl, tokenConfigured, canRemove }) => {
        const endpoint: string = `${path}/${provider}`;
        const tokenVariable: string = provider === "youtube" ? "YOUTUBE_REFRESH_TOKEN" : "TIKTOK_REFRESH_TOKEN";
        return (
          <div key={provider} className={classes.keyGroup}>
            <div className={classes.row}>
              <h3>{tr(provider === "youtube" ? I18N_KEYS.YOUTUBE : I18N_KEYS.TIKTOK)}</h3>
              <Badge tone={account ? "published" : "draft"} status>
                {tr(account ? I18N_KEYS.SOCIAL_LINKED : I18N_KEYS.SOCIAL_UNLINKED)}
              </Badge>
              {account && <span>{account.name}</span>}
              <span className={classes.grow} />
              {tokenConfigured && (
                <Button
                  variant={account ? "default" : "primary"}
                  disabled={busy !== null}
                  onClick={() =>
                    run(
                      provider,
                      async () => {
                        await api(`${endpoint}/verify-token`, { method: "POST" });
                        await refetch();
                        notify(tr(I18N_KEYS.SOCIAL_ACCOUNT_LINKED));
                      },
                      (message) => notify(message, "error"),
                    )
                  }
                >
                  {tr(I18N_KEYS.SOCIAL_VERIFY_TOKEN)}
                </Button>
              )}
              {configured && (
                <Button
                  variant={account ? "default" : "primary"}
                  disabled={busy !== null}
                  onClick={() =>
                    run(
                      provider,
                      async () => {
                        const result: { url: string } = await api(`${endpoint}/start`, { method: "POST" });
                        location.assign(result.url);
                      },
                      (message) => notify(message, "error"),
                    )
                  }
                >
                  {tr(account ? I18N_KEYS.SOCIAL_RECONNECT : I18N_KEYS.SOCIAL_CONNECT)}
                </Button>
              )}
              {canRemove && (
                <Button
                  disabled={busy !== null}
                  onClick={() =>
                    run(
                      provider,
                      async () => {
                        await api(endpoint, { method: "DELETE" });
                        await refetch();
                      },
                      (message) => notify(message, "error"),
                    )
                  }
                >
                  {tr(I18N_KEYS.SOCIAL_REMOVE_LINK)}
                </Button>
              )}
            </div>
            {!configured && !tokenConfigured && (
              <p className={classes.small}>
                {tr(I18N_KEYS.SOCIAL_CONFIGURE_TOKEN)} <code>{tokenVariable}</code>
              </p>
            )}
            {!configured && !tokenConfigured && (
              <p className={classes.small}>
                {tr(callbackUrl ? I18N_KEYS.SOCIAL_CONFIGURE_PROVIDER : I18N_KEYS.SOCIAL_TIKTOK_HTTPS)}
                {callbackUrl && (
                  <>
                    {" "}
                    <code>{callbackUrl}</code>
                  </>
                )}
              </p>
            )}
          </div>
        );
      })}
    </Panel>
  );
}
