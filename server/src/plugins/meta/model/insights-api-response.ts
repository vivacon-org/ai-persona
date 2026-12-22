export type InsightsApiResponse = {
  data?: { name: string; values?: { value?: number }[]; total_value?: { value?: number } }[];
};
