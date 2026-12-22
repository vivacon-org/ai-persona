import type { OAuthProvider } from "@/modules/shared/domain/port/oauth-provider";
import { DomainError } from "@/modules/shared/domain/valueobject/domain-error";
import type { OAuthAccount } from "@/modules/shared/domain/valueobject/oauth-account";
import type { OAuthContext } from "@/modules/shared/domain/valueobject/oauth-context";
import type { OAuthGrant } from "@/modules/shared/domain/valueobject/oauth-grant";
import type { OAuthLink } from "@/modules/shared/domain/valueobject/oauth-link";
import { MetaLogin } from "./meta-login";
import type { MetaPage } from "./model/meta-page";

const SCOPES: readonly string[] = [
  "pages_show_list",
  "pages_read_engagement",
  "pages_manage_posts",
  "read_insights",
  "business_management",
  "instagram_basic",
  "instagram_content_publish",
  "instagram_manage_insights",
];
/** Asked for only when the operator turned webhooks on: a Meta app without them would refuse the whole login. */
const INBOX_SCOPES: readonly string[] = [
  "instagram_manage_comments",
  "pages_manage_metadata",
  "pages_read_user_content",
  "pages_manage_engagement",
];

/**
 * Facebook Login for Business. The account in use is a Facebook Page (with its Instagram account): its token and ids
 * become the persona's Meta keys, so everything else works the same as with pasted keys.
 */
export class MetaOAuthProvider implements OAuthProvider {
  readonly id: string = "meta";
  readonly name: string = "Meta";
  readonly accountKeys: readonly string[] = ["META_ACCESS_TOKEN", "META_PAGE_ID", "META_IG_USER_ID"];

  constructor(private graphVersion: string) {}

  usesPkce(): boolean {
    return false;
  }

  async authorizeUrl(context: OAuthContext, state: string): Promise<string> {
    const { clientId, redirectUri, loginConfigId } = context.app;
    const scope: string = [...SCOPES, ...(context.webhooksOn ? INBOX_SCOPES : [])].join(",");
    const url: URL = new URL(this.login(context).dialogUrl());
    url.search = new URLSearchParams({
      client_id: clientId,
      redirect_uri: redirectUri,
      response_type: "code",
      ...(loginConfigId ? { config_id: loginConfigId } : { scope }),
      state,
    }).toString();
    return url.href;
  }

  async connect(context: OAuthContext, code: string): Promise<OAuthLink> {
    const login: MetaLogin = this.login(context);
    const userToken: string = await login.userToken(code);
    const pages: MetaPage[] = await login.pages(userToken);
    const first: MetaPage | undefined = pages.find((page) => page.instagram) ?? pages[0];
    if (!first) throw new Error("No Facebook Page was shared with the app.");
    return {
      // The long-lived user token is kept (encrypted) only to switch Pages later; publishing uses the Page token.
      grant: { accessToken: userToken, refreshToken: "", scope: null, expiresAt: null, refreshExpiresAt: null },
      account: accountOf(first),
      accounts: pages.map(accountOf),
    };
  }

  /** Page tokens do not expire, but the user can revoke them. */
  async check(context: OAuthContext): Promise<boolean> {
    const token: string | undefined = context.keys.META_ACCESS_TOKEN;
    if (!token) return false;
    await this.login(context).check(token);
    return true;
  }

  async accounts(context: OAuthContext, grant: OAuthGrant): Promise<OAuthAccount[]> {
    const pages: MetaPage[] = await this.login(context)
      .pages(grant.accessToken)
      .catch(() => {
        throw new DomainError("Meta login expired. Reconnect Meta to choose another Page.", "unavailable");
      });
    return pages.map(accountOf);
  }

  subscribe(context: OAuthContext, account: OAuthAccount): Promise<void> {
    return this.login(context).subscribe(account.id, account.keys?.META_ACCESS_TOKEN ?? "");
  }

  private login({ app, fetcher }: OAuthContext): MetaLogin {
    return new MetaLogin(this.graphVersion, app, fetcher);
  }
}

function accountOf(page: MetaPage): OAuthAccount {
  return {
    id: page.id,
    name: page.instagram?.username ? `${page.name} · @${page.instagram.username}` : page.name,
    keys: {
      META_ACCESS_TOKEN: page.token,
      META_PAGE_ID: page.id,
      META_IG_USER_ID: page.instagram?.id ?? null,
    },
    webhookIds: [page.id, ...(page.instagram ? [page.instagram.id] : [])],
  };
}
