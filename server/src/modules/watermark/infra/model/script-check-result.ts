import type { JsonObject } from "../../../shared/domain/valueobject/json-value";
export type ScriptCheckResult = {
  code: number | null;
  status: string;
  message: string;
  details?: JsonObject;
};
