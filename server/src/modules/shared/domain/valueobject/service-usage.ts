/** How much of a third-party service's limits the persona has used. */
export type ServiceUsage = {
  /** Percent of the service's rate limit; null when it reports none. */
  percent: number | null;
  /** Set while calls are paused to stay under the limit. */
  pausedUntil: number | null;
  /** Calls today per AI model. */
  models: { model: string; used: number; limit: { rpm: number; rpd: number } | null }[];
};
