import type { AntigravityQuotaWindow } from "./antigravity-quota-window";

export type AntigravityQuotaGroup = {
  name: string;
  description?: string | null;
  windows: AntigravityQuotaWindow[];
};
