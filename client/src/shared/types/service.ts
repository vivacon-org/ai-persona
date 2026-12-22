/** A turned-on integration: is it connected, and how much of its limits is used. */
export type Service = {
  id: string;
  name: string;
  category: "social" | "ai";
  connected: boolean;
  usage: {
    /** Percent of its rate limit; null when it reports none. */
    percent: number | null;
    pausedUntil: number | null;
    models: { model: string; used: number; limit: { rpm: number; rpd: number } | null }[];
  } | null;
};
