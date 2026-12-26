export type TrendQuery = {
  maxAgeDays?: number;
  sourceId?: string;
  sourceIds?: string[];
  type?: "image" | "carousel" | "video";
};
