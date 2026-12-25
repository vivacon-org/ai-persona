import type { Hono } from "hono";
import type { PersonaKeyInfo } from "@/modules/accounts";
import type { BrowserStatus } from "@/modules/browser";
import type { SocialConnection } from "@/modules/settings";
import { DomainError } from "@/modules/shared/domain/valueobject/domain-error";
import { jsonBody } from "@/modules/shared/infra/http/request-body";
import { expectBoolean } from "@/modules/shared/infra/http/request-validators";
import type { Plugin } from "@/plugins/plugin";
import type { Integrations } from "./integrations";
import type { IntegrationView } from "./integration-view";
import { webhookPath, webhookSecrets } from "./webhook-routes";
import type { Config } from "@/modules/shared/domain/valueobject/config";

export type IntegrationRoutesDeps = {
  operator: boolean;
  config: Config;
  integrations: Integrations;
  personaKeys: {
    list(): Promise<PersonaKeyInfo[]>;
    update(values: Record<string, string | null>): Promise<void>;
  };
  socialOAuthService: {
    status(origin: string, operator: boolean): Promise<SocialConnection[]>;
    disconnect(provider: string): Promise<void>;
  };
  browserLinkService: { status(): Promise<BrowserStatus>; disconnect(): Promise<void> };
  setPluginEnabled(pluginId: string, enabled: boolean): Promise<void>;
};

/**
 * The Integrations page: every plugin with this persona's state, its on/off switch, Test, and Disconnect (deletes its
 * keys and linked account). Keys are saved through /api/keys and accounts linked through /api/connections.
 */
export function integrationRoutes(app: Hono, deps: IntegrationRoutesDeps): void {
  app.use("/api/integrations/*", async (ctx, next) => {
    ctx.header("Cache-Control", "no-store");
    await next();
  });
  const requirePlugin: (id: string) => Plugin = (id: string) => {
    const plugin: Plugin | undefined = deps.integrations.plugins.find(({ manifest }) => manifest.id === id);
    if (!plugin) throw new DomainError("Unknown integration", "not_found");
    return plugin;
  };

  app.get("/api/integrations", async (ctx) => {
    ctx.header("Cache-Control", "no-store");
    const [keys, connections, browser]: [PersonaKeyInfo[], SocialConnection[], BrowserStatus] = await Promise.all([
      deps.personaKeys.list(),
      deps.socialOAuthService.status(new URL(ctx.req.url).origin, deps.operator),
      deps.browserLinkService.status(),
    ]);
    const views: IntegrationView[] = deps.integrations.plugins.map(({ manifest, webhook }) => ({
      id: manifest.id,
      name: manifest.name,
      category: manifest.category,
      description: manifest.description,
      docsUrl: manifest.docsUrl ?? null,
      capabilities: manifest.capabilities,
      enabled: deps.integrations.enabled(manifest.id),
      keys: keys.filter((key) => key.group === manifest.id),
      connection: connections.find((connection) => connection.provider === manifest.id) ?? null,
      connectHint: manifest.oauth?.hint ?? null,
      browser: manifest.browser ? browser : null,
      webhook:
        webhook && deps.operator
          ? {
              callbackUrl: (deps.config.appUrl ?? new URL(ctx.req.url).origin) + webhookPath(manifest.id),
              ready: webhookSecrets(deps.config, manifest.id) !== null,
            }
          : null,
    }));
    return ctx.json(views);
  });

  app.put(
    "/api/integrations/:id",
    jsonBody((data) => ({ enabled: expectBoolean(data, "enabled") })),
    async (ctx) => {
      const plugin: Plugin = requirePlugin(ctx.req.param("id"));
      await deps.setPluginEnabled(plugin.manifest.id, ctx.req.valid("json").enabled);
      return ctx.json({ ok: true });
    },
  );

  app.post("/api/integrations/:id/test", async (ctx) => {
    const plugin: Plugin = requirePlugin(ctx.req.param("id"));
    return ctx.json(await deps.integrations.test(plugin.manifest.id));
  });

  app.delete("/api/integrations/:id/connection", async (ctx) => {
    const { manifest }: Plugin = requirePlugin(ctx.req.param("id"));
    if (manifest.oauth) await deps.socialOAuthService.disconnect(manifest.id);
    if (manifest.browser) await deps.browserLinkService.disconnect();
    if (manifest.credentials.length)
      await deps.personaKeys.update(Object.fromEntries(manifest.credentials.map((field) => [field.name, null])));
    return ctx.json({ ok: true });
  });
}
