import type { InboxEvent } from "@/modules/inbox";

/** What one webhook request says about one provider account. */
export type WebhookDelivery = { accountId: string; events: InboxEvent[] };
