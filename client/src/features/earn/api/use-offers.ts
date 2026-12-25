import type { UseQueryResult } from "@tanstack/react-query";
import type { OffersView } from "@/features/earn/types";
import { useApiView } from "@/shared/hooks";
import type { Notify } from "@/shared/types";

export function useOffers(active: boolean, notify: Notify): UseQueryResult<OffersView, Error> {
  return useApiView<OffersView>("/api/offers", active, notify);
}
