import type { Env, MiddlewareHandler } from "hono";
import { validator } from "hono/validator";
import { DomainError } from "@/modules/shared/domain/valueobject/domain-error";
import type { JsonObject, JsonValue } from "@/modules/shared/domain/valueobject/json-value";

/** Reads a JSON request body and validates it is a plain object (empty body -> {}). */
export async function readJsonObject(context: { req: { text: () => Promise<string> } }): Promise<JsonObject> {
  const raw: string = await context.req.text();
  if (!raw.trim()) return {};
  let parsed: JsonValue;
  try {
    parsed = JSON.parse(raw) as JsonValue;
  } catch {
    throw new DomainError("Invalid JSON body.", "invalid");
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new DomainError("JSON body must be an object.", "invalid");
  }
  return parsed as JsonObject;
}

/** Reads and validates an optional JSON object body (empty body treated as {}). Throws 400 DomainError on failure. */
export async function parseBody<T>(
  context: { req: { text: () => Promise<string> } },
  parse: (data: JsonObject) => T,
): Promise<T> {
  return parse(await readJsonObject(context));
}

/** Kept for routes migrating to parseBody/jsonBody; strictly verifies the body is a JSON object. */
export async function body<T>(context: { req: { text: () => Promise<string> } }): Promise<T> {
  return (await readJsonObject(context)) as T;
}

/** Hono validator middleware for required JSON object request bodies. Returns 400 on invalid input. */
/** The middleware jsonBody returns: the parsed T is both the declared input and c.req.valid("json"). */
export type JsonBodyMiddleware<T> = MiddlewareHandler<Env, string, { in: { json: T }; out: { json: T } }>;

export function jsonBody<T>(parse: (data: JsonObject) => T): JsonBodyMiddleware<T> {
  // hono types the result with a conditional on T that stays unresolved while T is generic; for any concrete T it is
  // exactly JsonBodyMiddleware<T>, so this one assertion names that type instead of leaking hono's internals.
  return validator("json", (value, context) => {
    const raw: JsonValue = value as JsonValue;
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
      return context.json({ error: "JSON body must be an object." }, 400);
    }
    try {
      return parse(raw as JsonObject);
    } catch (error) {
      if (error instanceof DomainError) return context.json({ error: error.message }, 400);
      throw error;
    }
  }) as JsonBodyMiddleware<T>;
}
