import type { Source } from "@/features/trends";
import { useApiView } from "@/shared/hooks";
import type { Notify } from "@/shared/types";
import type { Growth, HashtagSlot } from "@/features/settings/types";

type SetupView = { sources: Source[]; hashtags: HashtagSlot[]; growth: Growth[] };

export function useSetup(active: boolean, notify: Notify) {
  return useApiView<SetupView>("/api/setup", active, notify);
}
