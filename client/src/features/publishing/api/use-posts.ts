import type { FlowResult } from "@/features/studio";
import { useApiView } from "@/shared/hooks";
import type { Notify } from "@/shared/types";
import type { MetricsRow, Publication } from "@/features/publishing/types";

type PostsView = { results: FlowResult[]; publications: Publication[]; insights: MetricsRow[] };

export function usePosts(active: boolean, notify: Notify) {
  return useApiView<PostsView>("/api/posts/view", active, notify);
}
