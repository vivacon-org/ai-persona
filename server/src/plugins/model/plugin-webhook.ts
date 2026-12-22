import type { JsonObject } from "@/modules/shared/domain/valueobject/json-value";
import type { WebhookDelivery } from "./webhook-delivery";
import type { WebhookSecrets } from "./webhook-secrets";

/**
 * A provider that pushes events to POST /api/webhooks/<plugin id>. It works for the whole server, before any persona is
 * known: the core checks the signature first, then finds the personas of each delivery's account.
 */
export interface PluginWebhook {
  /** The provider's GET handshake: what to answer, or null to refuse it. */
  handshake(query: URLSearchParams, secrets: WebhookSecrets): string | null;
  /** Whether the raw body was signed by the provider. Must compare in constant time. */
  verify(body: Uint8Array<ArrayBuffer>, headers: Headers, secrets: WebhookSecrets): Promise<boolean>;
  /** Reads a verified payload; anything unknown is skipped, never an error (the provider would send it again). */
  parse(payload: JsonObject): WebhookDelivery[];
}
