import type { FeatureId } from "./feature";

export type LimitItem = {
  name: string;
  short: string;
  level: "ok" | "warn" | "bad";
  state: string;
  enabled?: boolean;
  used?: number;
  max?: number;
  unit?: string;
  note?: string;
  /** The integration it belongs to; unset for the app's own limits. */
  service?: string;
  /** Set when it says that a part of the app has no provider. */
  feature?: FeatureId;
};
