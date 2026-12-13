import type { AntigravityQuotaWindow } from "./antigravity-quota-window";

export interface AntigravityQuotaGroup {
  name: string;
  description?: string | null;
  windows: AntigravityQuotaWindow[];
}
