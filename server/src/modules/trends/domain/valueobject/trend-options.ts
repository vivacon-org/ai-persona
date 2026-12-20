import type { SourceKind } from "@/modules/trends/domain/entity/source";

export type TrendOptions = {
  pageSize: Record<SourceKind, number>; // posts per request; hashtags are slow at Meta, so they come in small pages
  everyHours: Record<SourceKind, number>; // how often the timer fetches each kind
  accountPriority: number; // account posts rank this many times higher
};

export const DEFAULT_TREND_OPTIONS: TrendOptions = {
  pageSize: { account: 12, hashtag: 8 },
  everyHours: { account: 1, hashtag: 3 },
  accountPriority: 2,
};
