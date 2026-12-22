import { asJsonObject } from "@/modules/shared/domain/util/json-object";
import type { JsonObject, JsonValue } from "@/modules/shared/domain/valueobject/json-value";
import type { OAuthApp } from "@/modules/shared/domain/valueobject/oauth-app";
import { META_GRAPH_URL } from "./meta-urls";
import type { MetaPage } from "./model/meta-page";
import { oauthJson } from "@/modules/shared/infra/client/oauth-code-flow";

/**
 * Facebook Login for Business with the operator's Meta app: the login code becomes a long-lived (60-day) user token,
 * and the Page tokens read with it do not expire. Instagram publishing and insights use the Page token.
 */
export class MetaLogin {
  constructor(
    private version: string,
    private app: OAuthApp,
    private fetcher: typeof fetch,
  ) {}

  dialogUrl(): string {
    return `https://www.facebook.com/${this.version}/dialog/oauth`;
  }

  async userToken(code: string): Promise<string> {
    const { clientId, clientSecret, redirectUri }: OAuthApp = this.app;
    const short: string = await this.token({
      client_id: clientId,
      client_secret: clientSecret,
      redirect_uri: redirectUri,
      code,
    });
    return this.token({
      grant_type: "fb_exchange_token",
      client_id: clientId,
      client_secret: clientSecret,
      fb_exchange_token: short,
    });
  }

  /** The Pages the user granted, each with its Page token and linked Instagram business account. */
  async pages(userToken: string): Promise<MetaPage[]> {
    const fields: string = "id,name,access_token,instagram_business_account{id,username}";
    const body: JsonObject = await this.graph(`me/accounts?fields=${encodeURIComponent(fields)}&limit=100`, userToken);
    const data: JsonValue | undefined = body.data;
    const pages: MetaPage[] = [];
    for (const item of Array.isArray(data) ? data : []) {
      const page: JsonObject = asJsonObject(item);
      const instagram: JsonObject = asJsonObject(page.instagram_business_account);
      if (typeof page.id !== "string" || typeof page.access_token !== "string" || !page.access_token) continue;
      pages.push({
        id: page.id,
        name: typeof page.name === "string" ? page.name : page.id,
        token: page.access_token,
        instagram:
          typeof instagram.id === "string"
            ? { id: instagram.id, username: typeof instagram.username === "string" ? instagram.username : "" }
            : null,
      });
    }
    return pages;
  }

  /** Throws ProviderRejectedError when Meta turns the (Page) token down. */
  async check(token: string): Promise<void> {
    await this.graph("me?fields=id", token);
  }

  /**
   * Asks Meta to push this Page's (and its Instagram account's) comments to the app's webhook. Apps without the
   * Instagram fields may refuse them: the Page feed alone is asked for then.
   */
  async subscribe(pageId: string, pageToken: string): Promise<void> {
    const ask = (fields: string): Promise<JsonObject> =>
      this.json(
        `${META_GRAPH_URL}${this.version}/${pageId}/subscribed_apps?subscribed_fields=${fields}`,
        { Authorization: `Bearer ${pageToken}` },
        "POST",
      );
    await ask("feed,comments,mentions").catch(() => ask("feed"));
  }

  private async token(params: Record<string, string>): Promise<string> {
    const url: string = `${META_GRAPH_URL}${this.version}/oauth/access_token?${new URLSearchParams(params)}`;
    const token: JsonValue | undefined = (await this.json(url, {})).access_token;
    if (typeof token !== "string" || !token) throw new Error("Meta omitted the access token.");
    return token;
  }

  private graph(path: string, token: string): Promise<JsonObject> {
    return this.json(`${META_GRAPH_URL}${this.version}/${path}`, { Authorization: `Bearer ${token}` });
  }

  private json(url: string, headers: Record<string, string>, method: "GET" | "POST" = "GET"): Promise<JsonObject> {
    return oauthJson(this.fetcher, url, { ...(method === "POST" ? { method } : {}), headers });
  }
}
