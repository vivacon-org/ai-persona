import { I18N_KEYS, tr } from "@/shared/i18n";
import type { JsonValue } from "@/shared/types";

export type RequestOptions = RequestInit & { json?: JsonValue };

export async function request<T>(path: string, init: RequestOptions = {}): Promise<T> {
  const { json, ...rest }: RequestOptions = init;
  const headers: HeadersInit | undefined = json !== undefined ? { "Content-Type": "application/json" } : rest.headers;
  const body: BodyInit | null | undefined = json !== undefined ? JSON.stringify(json) : rest.body;
  const response: Response = await fetch(path, {
    ...rest,
    method: rest.method ?? (json !== undefined ? "POST" : "GET"),
    ...(headers !== undefined ? { headers } : {}),
    ...(body !== undefined ? { body } : {}),
  });
  const data: JsonValue = await response.json().catch(() => ({}));
  // Logged out (cookie expired or password changed elsewhere): App shows the login page.
  if (response.status === 401 && !path.startsWith("/api/auth/")) dispatchEvent(new Event("aip:logged-out"));
  if (!response.ok) {
    const message: JsonValue | undefined =
      data && typeof data === "object" && !Array.isArray(data) ? data.error : undefined;
    throw new Error(typeof message === "string" ? message : tr(I18N_KEYS.HTTP_VALUE1, { value1: response.status }));
  }
  return data as T;
}
