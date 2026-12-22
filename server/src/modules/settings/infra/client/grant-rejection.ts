import type { JsonObject } from "@/modules/shared/domain/valueobject/json-value";
import { asJsonObject } from "@/modules/shared/domain/util/json-object";

/**
 * Only an answer that says the saved grant itself is no good means "reconnect": OAuth invalid_grant / invalid_token
 * (TikTok, Google) or Meta's error 190 (expired or revoked token). Rate limits (429, Meta codes 4/17/32/613) and
 * server errors are temporary and retried.
 */
export function isGrantRejection(status: number, body: JsonObject): boolean {
  if (status === 429 || status >= 500) return false;
  const metaError: JsonObject = asJsonObject(body.error);
  if (typeof metaError.code === "number") return metaError.code === 190;
  return status === 401 || body.error === "invalid_grant" || body.error === "invalid_token";
}
