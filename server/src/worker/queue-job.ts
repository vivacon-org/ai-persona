export type QueueJob =
  | { sourceId: string }
  | { insightPubId: string }
  | { publishId: string };
