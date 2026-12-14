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
};
