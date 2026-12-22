import type { JsonObject } from "../valueobject/json-value";

/** The value as a JSON object, or {} when it is anything else (null, an array, a primitive). */
export function asJsonObject(value: unknown): JsonObject {
  return value !== null && typeof value === "object" && !Array.isArray(value) ? (value as JsonObject) : {};
}
