import { api, request } from "@/shared/api";
import type { WatermarkMode, WatermarkScriptDecision, WatermarkStatusView } from "@/features/watermark/types";

export const WATERMARK_ENDPOINTS = {
  general: "/api/watermark",
  custom: "/api/watermark/custom",
} as const satisfies Record<WatermarkMode, string>;
export const POLL_MS: number = 1200;

export function readActivity(
  endpoint: string,
  item: string | null,
  logOffset: number,
  signal?: AbortSignal,
): Promise<WatermarkStatusView> {
  const query: URLSearchParams = new URLSearchParams({ ...(item ? { item } : {}), logOffset: String(logOffset) });
  return request<WatermarkStatusView>(`${endpoint}/status?${query}`, signal ? { signal } : {});
}

export function decideScript(endpoint: string, itemId: string, decision: WatermarkScriptDecision): Promise<void> {
  return api(`${endpoint}/items/${encodeURIComponent(itemId)}/script-decision`, { json: { decision } });
}
