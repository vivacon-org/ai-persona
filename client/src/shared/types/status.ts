export type Status = {
  meta: boolean;
  metaUsage: number;
  metaPausedUntil: number | null;
  gemini: boolean;
  geminiUsage: { model: string; used: number; limit: { rpm: number; rpd: number } | null }[];
  hashtagsThisWeek: number;
  autoPublish: boolean;
  accountEveryHours: number;
  hashtagEveryHours: number;
  accountPriority: number;
  quotaResetsAt: number;
  features?: { watermarkGeneralTab?: boolean; watermarkCustomAvailable?: boolean };
};
