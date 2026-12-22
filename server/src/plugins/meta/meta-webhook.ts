import type { InboxEvent } from "@/modules/inbox";
import { asJsonObject } from "@/modules/shared/domain/util/json-object";
import type { JsonObject, JsonValue } from "@/modules/shared/domain/valueobject/json-value";
import type { PluginWebhook } from "@/plugins/model/plugin-webhook";
import type { WebhookDelivery } from "@/plugins/model/webhook-delivery";
import type { WebhookSecrets } from "@/plugins/model/webhook-secrets";
import { stringOf } from "./meta-comment-payload";

const encoder: TextEncoder = new TextEncoder();

/** Meta sends seconds, and milliseconds for some products. */
function timeOf(value: JsonValue | undefined, fallback: number): number {
  if (typeof value === "string") return Date.parse(value) || fallback;
  if (typeof value !== "number" || value <= 0) return fallback;
  return value < 1e12 ? value * 1000 : value;
}

/** Instagram "comments" and "mentions" (the account id is the Instagram professional account). */
function instagramEvent(accountId: string, field: JsonValue | undefined, value: JsonObject, at: number): InboxEvent[] {
  const postId: string | null = stringOf(asJsonObject(value.media).id) ?? stringOf(value.media_id);
  if (field === "mentions") {
    const externalId: string | null = stringOf(value.comment_id) ?? postId;
    if (!externalId) return [];
    // Only ids: the text is read at the next sync.
    const mention: InboxEvent = {
      type: "message",
      message: {
        platform: "instagram",
        kind: "mention",
        externalId,
        parentId: null,
        postId,
        permalink: null,
        author: null,
        text: "",
        at,
        answered: false,
      },
    };
    return [mention];
  }
  // The reference calls it comment_id; id is accepted too.
  const externalId: string | null = stringOf(value.comment_id) ?? stringOf(value.id);
  if (field !== "comments" || !externalId) return [];
  const from: JsonObject = asJsonObject(value.from);
  const parentId: string | null = stringOf(value.parent_id);
  // The account's own comment. from.id can also be an app-scoped id that looks like anybody else's: InboxService drops
  // the replies it sent itself, and the hourly sync removes the rest by username.
  if (from.id === accountId) return parentId ? [{ type: "answered", platform: "instagram", externalId: parentId }] : [];
  return [
    {
      type: "message",
      message: {
        platform: "instagram",
        kind: "comment",
        externalId,
        parentId,
        postId,
        permalink: null,
        author: stringOf(from.username),
        text: stringOf(value.text) ?? "",
        at,
        answered: false,
      },
    },
  ];
}

/** Facebook Page "feed": comments added, edited and removed (the account id is the Page). */
function pageEvent(accountId: string, field: JsonValue | undefined, value: JsonObject, at: number): InboxEvent[] {
  const externalId: string | null = stringOf(value.comment_id);
  if (field !== "feed" || value.item !== "comment" || !externalId) return [];
  if (value.verb === "remove" || value.verb === "delete")
    return [{ type: "removed", platform: "facebook", externalId }];
  if (value.verb !== "add" && value.verb !== "edited") return [];
  const from: JsonObject = asJsonObject(value.from);
  const postId: string | null = stringOf(value.post_id);
  // A top-level comment names the post as its parent.
  const parent: string | null = stringOf(value.parent_id);
  const parentId: string | null = parent === postId ? null : parent;
  if (from.id === accountId) return parentId ? [{ type: "answered", platform: "facebook", externalId: parentId }] : [];
  return [
    {
      type: "message",
      message: {
        platform: "facebook",
        kind: "comment",
        externalId,
        parentId,
        postId,
        permalink: stringOf(value.permalink_url) ?? stringOf(asJsonObject(value.post).permalink_url),
        author: stringOf(from.name),
        text: stringOf(value.message) ?? "",
        at: timeOf(value.created_time, at),
        answered: false,
      },
    },
  ];
}

/** Meta Webhooks: one callback URL for every persona's Instagram account and Facebook Page. */
export const metaWebhook: PluginWebhook = {
  handshake(query: URLSearchParams, secrets: WebhookSecrets): string | null {
    const challenge: string | null = query.get("hub.challenge");
    return secrets.verifyToken &&
      query.get("hub.mode") === "subscribe" &&
      query.get("hub.verify_token") === secrets.verifyToken &&
      challenge &&
      /^[\w-]{1,200}$/.test(challenge)
      ? challenge
      : null;
  },

  async verify(body: Uint8Array<ArrayBuffer>, headers: Headers, secrets: WebhookSecrets): Promise<boolean> {
    const hex: string | undefined = /^sha256=([0-9a-f]{64})$/i.exec(headers.get("x-hub-signature-256") ?? "")?.[1];
    if (!hex || !secrets.signingSecret) return false;
    const signature: Uint8Array<ArrayBuffer> = Uint8Array.from(hex.match(/../g) ?? [], (byte) => parseInt(byte, 16));
    const key: CryptoKey = await crypto.subtle.importKey(
      "raw",
      encoder.encode(secrets.signingSecret),
      { name: "HMAC", hash: "SHA-256" },
      false,
      ["verify"],
    );
    return crypto.subtle.verify("HMAC", key, signature, body);
  },

  parse(payload: JsonObject): WebhookDelivery[] {
    const read: typeof instagramEvent | null =
      payload.object === "instagram" ? instagramEvent : payload.object === "page" ? pageEvent : null;
    if (!read || !Array.isArray(payload.entry)) return [];
    return payload.entry.map(asJsonObject).flatMap((entry) => {
      const accountId: string | null = stringOf(entry.id);
      if (!accountId || !Array.isArray(entry.changes)) return [];
      const at: number = timeOf(entry.time, Date.now());
      const events: InboxEvent[] = entry.changes.map(asJsonObject).flatMap(({ field, value }) =>
        // Meta documents both one value and a list of them.
        (Array.isArray(value) ? value : [value]).flatMap((one) => read(accountId, field, asJsonObject(one), at)),
      );
      return events.length ? [{ accountId, events }] : [];
    });
  },
};
