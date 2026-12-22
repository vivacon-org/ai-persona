import { asJsonObject } from "./json-object";
import type { JsonObject, JsonValue } from "@/modules/shared/domain/valueobject/json-value";

// Narrow values of a provider's JSON answer. Anything unexpected reads as empty, never as a wrong type.

export function objectsOf(value: JsonValue | undefined): JsonObject[] {
  return Array.isArray(value) ? value.map(asJsonObject) : [];
}

export function textOf(value: JsonValue | undefined): string | null {
  return typeof value === "string" && value ? value : null;
}

export function timeOf(value: JsonValue | undefined): number | null {
  const time: number = Date.parse(textOf(value) ?? "");
  return Number.isFinite(time) ? time : null;
}

export function httpsUrlOf(value: JsonValue | undefined): string | null {
  const url: URL | null = URL.parse(textOf(value) ?? "");
  return url?.protocol === "https:" && !url.username && !url.password ? url.href : null;
}
