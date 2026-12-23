import { useEffect, useEffectEvent, useRef, useState, type JSX, type ReactNode, type RefObject } from "react";
import { I18N_KEYS, tr } from "@/shared/i18n";
import classes from "@/shared/styles/classes";
import type { State } from "@/shared/types";
import { Button } from "./button";
import { StatusMessage } from "./status-message";

const BATCH_SIZE: number = 24;
const PRELOAD_DISTANCE: number = 400;

type InfiniteListProps<T> = {
  items: readonly T[];
  active?: boolean;
  loadNext?: (() => void) | undefined;
  page?: number;
  loading?: boolean;
  failed?: boolean;
  endMessage?: ReactNode;
  children: (item: T, index: number) => ReactNode;
  className?: string;
  container?: (rows: ReactNode) => JSX.Element;
};

/** Reveal local items first. Each new batch must reach the viewport before fetching another page. */
export function InfiniteList<T>({
  items,
  active = true,
  loadNext,
  page = 0,
  loading = false,
  failed = false,
  endMessage,
  className = classes.grid,
  container,
  children,
}: InfiniteListProps<T>): JSX.Element {
  const [limit, setLimit]: State<number> = useState(BATCH_SIZE);
  const marker: RefObject<HTMLDivElement | null> = useRef(null);
  const local: boolean = limit < items.length;
  const observe: boolean = active && !loading && !failed && (local || !!loadNext);
  const advance: () => void = useEffectEvent(() => {
    if (local) setLimit((count) => count + BATCH_SIZE);
    else loadNext?.();
  });

  useEffect(() => {
    const element: HTMLDivElement | null = marker.current;
    if (!element || !observe) return;
    let consumed: boolean = false;
    const next: () => void = () => {
      if (consumed) return;
      consumed = true;
      advance();
    };
    if (typeof IntersectionObserver === "undefined") {
      const check: () => void = () => {
        if (element.getClientRects().length && element.getBoundingClientRect().top <= innerHeight + PRELOAD_DISTANCE)
          next();
      };
      window.addEventListener("scroll", check, true);
      window.addEventListener("resize", check);
      check();
      return () => {
        window.removeEventListener("scroll", check, true);
        window.removeEventListener("resize", check);
      };
    }
    const observer: IntersectionObserver = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) next();
      },
      { rootMargin: `0px 0px ${PRELOAD_DISTANCE}px` },
    );
    observer.observe(element);
    return () => {
      consumed = true;
      observer.disconnect();
    };
  }, [observe, limit, items.length, page]);

  const rows: ReactNode = items.slice(0, limit).map(children);
  return (
    <>
      {container ? (
        container(rows)
      ) : (
        <div className={className} aria-busy={loading}>
          {rows}
        </div>
      )}
      {observe && <div ref={marker} aria-hidden="true" style={{ height: 1 }} />}
      {loading && <StatusMessage tone="loading" />}
      {failed && loadNext && <Button onClick={loadNext}>{tr(I18N_KEYS.RETRY)}</Button>}
      {!local && !loadNext && !loading && endMessage}
    </>
  );
}
