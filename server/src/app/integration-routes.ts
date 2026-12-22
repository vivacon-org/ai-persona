import type { Hono } from "hono";
import type { TenantKeyInfo } from "@/modules/accounts";
import type { SocialConnection, SocialProvider } from "@/modules/settings";
import { DomainError } from "@/modules/shared/domain/valueobject/domain-error";
import { jsonBody } from "@/modules/shared/infra/http/request-body";
import { expectBoolean } from "@/modules/shared/infra/http/request-validators";
import type { Plugin } from "@/plugins/plugin";
import { findPlugin, PLUGINS } from "@/plugins/registry";
import type { Integrations } from "./integrations";
import type { IntegrationView } from "./integration-view";
import { webhookPath, webhookSecrets } from "./webhook-routes";
import type { Config } from "@/modules/shared/domain/valueobject/config";

export type IntegrationRoutesDeps = {
  operator: boolean;
  config: Config;
  integrations: Integrations;
  tenantKeys: {
    list(): Promise<TenantKeyInfo[]>;
    update(values: Record<string, string | null>): Promise<void>;
  };
  socialOAuthService: {
    status(origin: string, operator: boolean): Promise<SocialConnection[]>;
    disconnect(provider: SocialProvider): Promise<void>;
  };
  setPluginEnabled(pluginId: string, enabled: boolean): Promise<void>;
};

/**
 * The Integrations page: every plugin with this tenant's state, its on/off switch, Test, and Disconnect (deletes its
 * keys and linked account). Keys are saved through /api/keys and accounts linked through /api/connections.
 */
export function integrationRoutes(app: Hono, deps: IntegrationRoutesDeps): void {
  app.use("/api/integrations/*", async (ctx, next) => {
    ctx.header("Cache-Control", "no-store");
    await next();
  });
  const requirePlugin: (id: string) => Plugin = (id: string) => {
    const plugin: Plugin | undefined = findPlugin(id);
    if (!plugin) throw new DomainError("Unknown integration", "not_found");
    return plugin;
  };

  app.get("/api/integrations", async (ctx) => {
    ctx.header("Cache-Control", "no-store");
    const [keys, connections]: [TenantKeyInfo[], SocialConnection[]] = await Promise.all([
      deps.tenantKeys.list(),
      deps.socialOAuthService.status(new URL(ctx.req.url).origin, deps.operator),
    ]);
    const views: IntegrationView[] = PLUGINS.map(({ manifest, webhook }) => ({
      id: manifest.id,
      name: manifest.name,
      category: manifest.category,
      description: manifest.description,
      docsUrl: manifest.docsUrl ?? null,
      capabilities: manifest.capabilities,
      enabled: deps.integrations.enabled(manifest.id),
      keys: keys.filter((key) => key.group === manifest.id),
      connection: connections.find((connection) => connection.provider === manifest.oauth?.provider) ?? null,
      connectHint: manifest.oauth?.hint ?? null,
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
    if (manifest.oauth) await deps.socialOAuthService.disconnect(manifest.oauth.provider);
    if (manifest.credentials.length)
      await deps.tenantKeys.update(Object.fromEntries(manifest.credentials.map((field) => [field.name, null])));
    return ctx.json({ ok: true });
  });
}
