export interface TrendQuery {
  maxAgeDays?: number;
  sourceId?: string;
  type?: "image" | "carousel" | "video";
}
