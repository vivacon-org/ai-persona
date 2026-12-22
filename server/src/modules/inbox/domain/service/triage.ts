import type { InboxIntent } from "@/modules/inbox/domain/valueobject/inbox-intent";

/** Buying or working together, in English and Vietnamese. */
const LEAD: RegExp =
  /\b(price|pricing|cost|how much|buy|purchase|order|shipping|discount|promo code|collab|collaboration|sponsor(?:ship)?|book(?:ing)?|dm me|link please)\b|(?:^|\s)(giá|bao nhiêu|mua|đặt hàng|ship|hợp tác|xin link|ib|inbox)(?=$|[\s?!.,])/iu;
const SPAM: RegExp =
  /\b(free followers|get followers|crypto|bitcoin|forex|investment|earn \$?\d+|whats ?app|telegram|onlyfans|promote (?:it|this) on|click (?:my|the) (?:link|bio))\b|https?:\/\//iu;
const QUESTION: RegExp = /[?？]|(?:^|\s)(how|what|where|when|who|why|which|ở đâu|là gì|khi nào|thế nào|sao)(?=$|\s)/iu;

/**
 * A quick guess from the words alone: free, instant, and only used to sort and label. It never hides or answers
 * anything by itself.
 */
export function triage(text: string): InboxIntent {
  if (SPAM.test(text)) return "spam";
  if (LEAD.test(text)) return "lead";
  if (QUESTION.test(text)) return "question";
  return "other";
}
