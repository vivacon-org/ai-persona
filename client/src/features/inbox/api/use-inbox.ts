import { useEffect } from "react";
import type { UseQueryResult } from "@tanstack/react-query";
import type { InboxData, InboxView } from "@/features/inbox/types";
import { useApiView } from "@/shared/hooks";
import type { Notify } from "@/shared/types";

const LIVE_REFRESH_MS: number = 60_000;

/** One list of the inbox. While comments are pushed to the server, the open tab looks again every minute. */
export function useInbox(view: InboxView, active: boolean, notify: Notify): UseQueryResult<InboxData, Error> {
  const result: UseQueryResult<InboxData, Error> = useApiView<InboxData>(`/api/inbox?view=${view}`, active, notify);
  const { refetch } = result;
  const live: boolean = result.data?.live ?? false;
  useEffect(() => {
    if (!active || !live) return;
    const timer: number = window.setInterval(() => {
      if (!document.hidden) void refetch();
    }, LIVE_REFRESH_MS);
    return () => window.clearInterval(timer);
  }, [active, live, refetch]);
  return result;
}
