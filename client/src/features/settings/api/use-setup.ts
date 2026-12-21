import type { Source } from "@/features/trends";
import { useApiView } from "@/shared/hooks";
import type { Notify } from "@/shared/types";
import type { Growth, HashtagSlot } from "@/features/settings/types";
import type { UseQueryResult } from "@tanstack/react-query";

type SetupView = { sources: Source[]; hashtags: HashtagSlot[]; growth: Growth[] };

export function useSetup(active: boolean, notify: Notify): UseQueryResult<SetupView, Error> {
  return useApiView<SetupView>("/api/setup", active, notify);
}
