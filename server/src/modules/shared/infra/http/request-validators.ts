import { DomainError } from "@/modules/shared/domain/valueobject/domain-error";
import type { JsonObject, JsonValue } from "@/modules/shared/domain/valueobject/json-value";

function fail(message: string): never {
  throw new DomainError(message, "invalid");
}

export function expectString(data: JsonObject, field: string, maxLength?: number): string {
  const value: JsonValue | undefined = data[field];
  if (typeof value !== "string") fail(`${field} is required`);
  if (maxLength !== undefined && value.length > maxLength) fail(`Too long: max ${maxLength} characters`);
  return value;
}

export function expectOptionalString(data: JsonObject, field: string, fallback = ""): string {
  const value: JsonValue | undefined = data[field];
  if (value === undefined) return fallback;
  if (typeof value !== "string") fail(`${field} must be a string.`);
  return value;
}

export function expectStringOrUndefined(data: JsonObject, field: string): string | undefined {
  const value: JsonValue | undefined = data[field];
  if (value === undefined) return undefined;
  if (typeof value !== "string") fail(`${field} must be a string.`);
  return value;
}

export function expectNullableString(data: JsonObject, field: string): string | null | undefined {
  const value: JsonValue | undefined = data[field];
  if (value === undefined || value === null) return value;
  if (typeof value !== "string") fail(`${field} must be a string or null.`);
  return value;
}

export function expectBoolean(data: JsonObject, field: string): boolean {
  const value: JsonValue | undefined = data[field];
  if (typeof value !== "boolean") fail(`${field} must be a boolean.`);
  return value;
}

export function expectOptionalBoolean(data: JsonObject, field: string, fallback = false): boolean {
  const value: JsonValue | undefined = data[field];
  if (value === undefined) return fallback;
  if (typeof value !== "boolean") fail(`${field} must be a boolean.`);
  return value;
}

export function expectEnum<T extends string>(data: JsonObject, field: string, allowed: readonly T[]): T {
  const value: JsonValue | undefined = data[field];
  if (typeof value !== "string" || !allowed.includes(value as T)) {
    fail(`${field} must be one of: ${allowed.join(", ")}.`);
  }
  return value as T;
}

export function expectOptionalEnum<T extends string>(
  data: JsonObject,
  field: string,
  allowed: readonly T[],
): T | undefined {
  if (data[field] === undefined) return undefined;
  return expectEnum(data, field, allowed);
}

export function expectOptionalNullableEnum<T extends string>(
  data: JsonObject,
  field: string,
  allowed: readonly T[],
): T | null | undefined {
  const value: JsonValue | undefined = data[field];
  if (value === undefined || value === null) return value;
  return expectEnum(data, field, allowed);
}

export function expectStringArray(data: JsonObject, field: string): string[] {
  const value: JsonValue | undefined = data[field];
  if (!Array.isArray(value) || !value.every((item) => typeof item === "string")) {
    fail(`${field} must be an array of strings.`);
  }
  return value as string[];
}

export function expectOptionalStringArray(data: JsonObject, field: string): string[] | undefined {
  if (data[field] === undefined) return undefined;
  return expectStringArray(data, field);
}

export function expectOptionalEnumArray<T extends string>(
  data: JsonObject,
  field: string,
  allowed: readonly T[],
): T[] | undefined {
  if (data[field] === undefined) return undefined;
  const items: string[] = expectStringArray(data, field);
  if (!items.every((item) => allowed.includes(item as T))) {
    fail(`${field} must contain only: ${allowed.join(", ")}.`);
  }
  return items as T[];
}

export function expectOptionalNumber(data: JsonObject, field: string): number | undefined {
  const value: JsonValue | undefined = data[field];
  if (value === undefined) return undefined;
  if (typeof value !== "number" || !Number.isFinite(value)) fail(`${field} must be a number.`);
  return value;
}

export function expectOptionalNullableNumber(data: JsonObject, field: string): number | null | undefined {
  const value: JsonValue | undefined = data[field];
  if (value === undefined || value === null) return value;
  if (typeof value !== "number" || !Number.isFinite(value)) fail(`${field} must be a timestamp or null.`);
  return value;
}

export function expectOptionalNonNegInt(data: JsonObject, field: string): number | undefined {
  const value: JsonValue | undefined = data[field];
  if (value === undefined) return undefined;
  if (typeof value !== "number" || !Number.isInteger(value) || value < 0) {
    fail(`${field} must be a non-negative integer.`);
  }
  return value;
}

export function expectOptionalPosInt(data: JsonObject, field: string): number | null {
  const value: JsonValue | undefined = data[field];
  if (value === undefined || value === null) return null;
  if (typeof value !== "number" || !Number.isInteger(value) || value <= 0) {
    fail(`${field} must be a positive integer timestamp.`);
  }
  return value;
}
