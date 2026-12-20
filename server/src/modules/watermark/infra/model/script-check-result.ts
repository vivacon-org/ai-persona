import type { JsonObject } from "@/modules/shared/domain/valueobject/json-value";
export type ScriptCheckResult = {
  code: number | null;
  status: string;
  message: string;
  details?: JsonObject;
};
