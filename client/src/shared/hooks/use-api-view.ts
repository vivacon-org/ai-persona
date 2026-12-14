import { useEffect } from "react";
import { useQuery, type UseQueryResult } from "@tanstack/react-query";
import { request } from "@/shared/api";
import type { Notify } from "@/shared/types";

export function useApiView<Data>(path: string, active: boolean, notify: Notify): UseQueryResult<Data, Error> {
  const result: UseQueryResult<Data, Error> = useQuery({
    queryKey: ["api", path],
    enabled: active,
    queryFn: ({ signal }) => request<Data>(path, { signal }),
  });
  useEffect(() => {
    if (active && result.error) notify(result.error.message, "error");
  }, [active, notify, result.error]);
  return result;
}
