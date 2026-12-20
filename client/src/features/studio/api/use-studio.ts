import type { Publication } from "@/features/publishing";
import { useApiView } from "@/shared/hooks";
import type { Notify } from "@/shared/types";
import type { CandidateView } from "@/features/studio/types";

type StudioView = { candidates: CandidateView[]; publications: Publication[] };

export function useStudio(active: boolean, notify: Notify) {
  return useApiView<StudioView>("/api/studio", active, notify);
}
