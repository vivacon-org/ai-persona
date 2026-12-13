import type { AntigravityAuthMode } from "./antigravity-auth-mode";
import type { AntigravityModel } from "./antigravity-model";
import type { AntigravityQuotaGroup } from "./antigravity-quota-group";

export interface AntigravityAccountStatus {
  supported: boolean;
  authMode: AntigravityAuthMode;
  apiKeySet: boolean;
  authenticated: boolean | null;
  available: boolean;
  models: AntigravityModel[];
  blocked?: string;
  error?: string;
  authPending?: "authenticate" | "sign-out";
  authUrl?: string;
  authNeedsCode?: boolean;
  authError?: string;
  quota?: { groups?: AntigravityQuotaGroup[]; error?: string; updatedAt?: number };
}
