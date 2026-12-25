import { useEffect } from "react";
import { useQuery, type UseQueryOptions, type UseQueryResult } from "@tanstack/react-query";
import { request } from "@/shared/api";
import type { Notify } from "@/shared/types";

export function useApiView<Data>(
  path: string,
  active: boolean,
  notify: Notify,
  { refetchInterval = false }: Pick<UseQueryOptions<Data>, "refetchInterval"> = {},
): UseQueryResult<Data, Error> {
  const result: UseQueryResult<Data, Error> = useQuery({
    queryKey: ["api", path],
    enabled: active,
    staleTime: 0,
    refetchInterval,
    queryFn: ({ signal }) => request<Data>(path, { signal }),
  });
  useEffect(() => {
    if (active && result.error) notify(result.error.message, "error");
  }, [active, notify, result.error]);
  return result;
}
