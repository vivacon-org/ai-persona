import type { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import type { Log } from "@/modules/shared/domain/port/logger";
import { asJsonObject } from "@/modules/shared/domain/util/json-object";
import type { Config } from "@/modules/shared/domain/valueobject/config";
import type { JsonObject } from "@/modules/shared/domain/valueobject/json-value";
import type { PluginWebhook } from "@/plugins/model/plugin-webhook";
import type { WebhookDelivery } from "@/plugins/model/webhook-delivery";
import type { WebhookSecrets } from "@/plugins/model/webhook-secrets";
import type { Plugin } from "@/plugins/plugin";

export type WebhookRoutesDeps = {
  config: Config;
  plugins: readonly Plugin[];
  log: Log;
  /** Hands verified events to the personas that linked each account. Throws when one could not be saved. */
  receiveWebhook(pluginId: string, deliveries: readonly WebhookDelivery[]): Promise<void>;
};

/** Providers batch up to about a thousand events: far below an upload. */
const MAX_BYTES: number = 1024 * 1024;

export function webhookPath(pluginId: string): string {
  return `/api/webhooks/${pluginId}`;
}

/** The operator's secrets for a plugin's webhook, or null while it is not set up. */
export function webhookSecrets(config: Config, pluginId: string): WebhookSecrets | null {
  const secrets: WebhookSecrets = {
    signingSecret: config.socialOAuth[pluginId]?.clientSecret ?? "",
    verifyToken: config.webhooks[pluginId]?.verifyToken ?? "",
  };
  return secrets.signingSecret && secrets.verifyToken ? secrets : null;
}

function parsePayload(body: Uint8Array): JsonObject | null {
  try {
    return asJsonObject(JSON.parse(new TextDecoder().decode(body)));
  } catch {
    return null;
  }
}

/**
 * Events pushed by providers. No login: the provider's signature is the proof, checked on the raw body before anything
 * is read. A failure to save answers 500, so the provider sends the events again (saving twice is harmless).
 */
export function webhookRoutes(app: Hono, { config, plugins, log, receiveWebhook }: WebhookRoutesDeps): void {
  const setUp = (pluginId: string): { webhook: PluginWebhook; secrets: WebhookSecrets } | null => {
    const webhook: PluginWebhook | undefined = plugins.find(({ manifest }) => manifest.id === pluginId)?.webhook;
    const secrets: WebhookSecrets | null = webhookSecrets(config, pluginId);
    return webhook && secrets ? { webhook, secrets } : null;
  };

  app.get(webhookPath(":plugin"), (ctx) => {
    const found = setUp(ctx.req.param("plugin") ?? "");
    if (!found) return ctx.text("Not found", 404);
    const answer: string | null = found.webhook.handshake(new URL(ctx.req.url).searchParams, found.secrets);
    return answer === null ? ctx.text("Forbidden", 403) : ctx.text(answer);
  });

  app.post(
    webhookPath(":plugin"),
    bodyLimit({ maxSize: MAX_BYTES, onError: (ctx) => ctx.text("Too large", 413) }),
    async (ctx) => {
      const pluginId: string = ctx.req.param("plugin") ?? "";
      const found = setUp(pluginId);
      if (!found) return ctx.text("Not found", 404);
      const body: Uint8Array<ArrayBuffer> = new Uint8Array(await ctx.req.arrayBuffer());
      if (!(await found.webhook.verify(body, ctx.req.raw.headers, found.secrets))) return ctx.text("Forbidden", 403);
      const payload: JsonObject | null = parsePayload(body);
      if (!payload) return ctx.text("Bad request", 400);
      try {
        await receiveWebhook(pluginId, found.webhook.parse(payload));
      } catch {
        log.error(`Webhook ${pluginId}: events not saved, asking for them again`);
        return ctx.text("Try again", 500);
      }
      return ctx.text("ok");
    },
  );
}
