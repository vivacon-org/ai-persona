// @vitest-environment jsdom
import { TrendsTab } from "@/features/trends";
import { queryClient } from "@/shared/api";
import userEvent from "@testing-library/user-event";
import { act, cleanup, render, screen } from "@testing-library/react";
import { createElement, type JSX } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { InfiniteList } from "@/shared/components";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it("reveals local batches before loading more and ignores stale or duplicate intersections", () => {
  const callbacks: (() => void)[] = [];
  vi.stubGlobal(
    "IntersectionObserver",
    class {
      constructor(private callback: (entries: { isIntersecting: boolean }[]) => void) {}
      observe(): void {
        callbacks.push(() => this.callback([{ isIntersecting: true }]));
      }
      disconnect(): void {}
    },
  );
  const loadNext: () => void = vi.fn();
  const items: number[] = Array.from({ length: 51 }, (_, index) => index);
  const list: (active: boolean, loading?: boolean) => JSX.Element = (active, loading = false) =>
    createElement(InfiniteList<number>, {
      items,
      active,
      loading,
      loadNext,
      children: (item) => createElement("article", { key: item }, item),
    });
  const view: ReturnType<typeof render> = render(list(false));
  expect(callbacks).toHaveLength(0);
  expect(screen.getAllByRole("article")).toHaveLength(24);
  view.rerender(list(true));
  act(() => {
    callbacks[0]!();
    callbacks[0]!();
  });
  expect(screen.getAllByRole("article")).toHaveLength(48);
  act(() => callbacks[1]!());
  expect(screen.getAllByRole("article")).toHaveLength(51);
  expect(loadNext).not.toHaveBeenCalled();
  view.rerender(list(false));
  act(() => callbacks[2]!());
  expect(loadNext).not.toHaveBeenCalled();
  view.rerender(list(true));
  act(() => {
    callbacks[3]!();
    callbacks[3]!();
  });
  expect(loadNext).toHaveBeenCalledTimes(1);
  view.rerender(list(true, true));
  expect(callbacks).toHaveLength(4);
});

it("retries a failed Trends request only on demand and stops after three empty pages", async () => {
  const user: ReturnType<typeof userEvent.setup> = userEvent.setup();
  let requests: number = 0;
  vi.stubGlobal(
    "IntersectionObserver",
    class {
      constructor(private callback: (entries: { isIntersecting: boolean }[]) => void) {}
      observe(): void {
        this.callback([{ isIntersecting: true }]);
      }
      disconnect(): void {}
    },
  );
  vi.stubGlobal("fetch", async (path: string) => {
    if (path === "/api/trends/progress") return Response.json({ running: false });
    if (path === "/api/trends/more") {
      requests++;
      if (requests === 1) return Response.json({ error: "Unavailable" }, { status: 503 });
      return Response.json({ newPosts: 0, hasMore: true });
    }
    return Response.json({
      sources: [
        { id: "account:sample", name: "sample", active: true, kind: "account", nextCursor: "next", lastFetchedAt: 1 },
      ],
      trends: [
        {
          id: "1",
          caption: "Sample",
          username: "sample",
          media: [],
          boost: 2,
          perHour: 10,
          mediaType: "IMAGE",
          likes: 1,
          comments: 1,
          postedAt: 1,
        },
      ],
    });
  });
  render(
    createElement(TrendsTab, {
      active: true,
      notify: vi.fn(),
      go: vi.fn(),
      refresh: vi.fn(),
      status: {
        services: [],
        capabilities: [
          {
            id: "trends",
            mode: "one",
            optional: false,
            state: "ready",
            chosen: false,
            providers: [{ id: "meta", name: "Meta", enabled: true, connected: true, used: true }],
            networks: [],
          },
        ],
        hashtagsThisWeek: 0,
        autoPublish: false,
        accountEveryHours: 6,
        hashtagEveryHours: 6,
        accountPriority: 1,
        quotaResetsAt: 0,
      },
      counts: null,
    }),
  );
  const retry: HTMLElement = await screen.findByRole("button", { name: "Retry" });
  expect(requests).toBe(1);
  await user.click(retry);
  await screen.findByText(/Loading paused after three pages/);
  expect(requests).toBe(4);
  expect(screen.getAllByRole("article")).toHaveLength(1);
  queryClient.clear();
});
