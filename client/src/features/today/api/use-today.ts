import type { MetricsRow, Publication } from "@/features/publishing";
import type { RankedPost } from "@/features/trends";
import { useApiView } from "@/shared/hooks";
import type { Notify } from "@/shared/types";

type TodayView = { trends: RankedPost[]; publications: Publication[]; insights: MetricsRow[] };

export function useToday(active: boolean, notify: Notify) {
  return useApiView<TodayView>("/api/today", active, notify);
}
