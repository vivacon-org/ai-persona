import { I18N_KEYS, tr } from "@/shared/i18n";
import { personaHeaders, reportPersonaChange } from "./open-persona";
import type { JsonValue } from "@/shared/types";

/** POSTs JSON and reads a file back (a generated image). Errors still come as JSON, like every other API call. */
export async function requestBlob(path: string, json: JsonValue): Promise<Blob> {
  const response: Response = await fetch(path, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...personaHeaders() },
    body: JSON.stringify(json),
  });
  if (response.status === 401) dispatchEvent(new Event("aip:logged-out"));
  if (!response.ok) {
    const data: JsonValue = await response.json().catch(() => ({}));
    reportPersonaChange(response.status, data);
    const message: JsonValue | undefined =
      data && typeof data === "object" && !Array.isArray(data) ? data.error : undefined;
    throw new Error(typeof message === "string" ? message : tr(I18N_KEYS.HTTP_VALUE1, { value1: response.status }));
  }
  return response.blob();
}
