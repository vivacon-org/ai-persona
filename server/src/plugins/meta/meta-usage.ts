import { asJsonObject } from "@/modules/shared/domain/util/json-object";

/** Meta's last usage reading, saved by any copy of the app; null when none is saved or it is unreadable. */
export function parseMetaUsage(raw: string | null): { usage: number; at: number } | null {
  if (!raw) return null;
  try {
    const { usage, at } = asJsonObject(JSON.parse(raw));
    return typeof usage === "number" && typeof at === "number" ? { usage, at } : null;
  } catch {
    return null;
  }
}
