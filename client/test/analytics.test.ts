// @vitest-environment jsdom
import { AnalyticsTab } from "@/features/analytics";
import type { Notify } from "@/shared/types";
import { statusOf } from "./support/status";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createElement } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { dailyPoints } from "@/features/analytics/components/daily-points";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it("starts in overview, shows the metric line in Details, and switches to the empty TikTok tab", async () => {
  const today: Date = new Date();
  const at: (offset: number) => number = (offset) =>
    new Date(today.getFullYear(), today.getMonth(), today.getDate() + offset, 12).getTime();
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(480);
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(180);
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe(): void {}
      unobserve(): void {}
      disconnect(): void {}
    },
  );
  const fetcher: ReturnType<typeof vi.fn<typeof fetch>> = vi.fn<typeof fetch>().mockImplementation(async () =>
    Response.json({
      posts: [
        {
          id: "example",
          title: "Instagram post",
          publishedAt: at(-4),
          url: "https://www.instagram.com/p/example/",
          thumbnail: "https://example.test/thumbnail.jpg",
          counts: { likes: 7, comments: 2 },
          history: [
            { at: at(-3), counts: { likes: 1, comments: 0 } },
            { at: at(-2), counts: { likes: 7, comments: 2 } },
          ],
        },
      ],
      next: null,
    }),
  );
  vi.stubGlobal("fetch", fetcher);
  const client: QueryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const user: ReturnType<typeof userEvent.setup> = userEvent.setup();
  render(
    createElement(
      QueryClientProvider,
      { client },
      createElement(AnalyticsTab, { active: true, status: statusOf(), notify: vi.fn() }),
    ),
  );
  expect(screen.getAllByRole("tab").map((tab) => tab.textContent)).toEqual([
    "Instagram",
    "Facebook",
    "YouTube",
    "TikTok",
  ]);
  const mode: HTMLElement = screen.getByRole("switch", { name: "Details" });
  expect(mode.getAttribute("aria-checked")).toBe("false");
  const overview: HTMLElement = await screen.findByRole("link", { name: "Instagram post" });
  expect(overview.querySelector("img")?.getAttribute("src")).toBe("https://example.test/thumbnail.jpg");
  expect(screen.getByRole("img", { name: "Likes 7" })).toBeTruthy();
  expect(screen.getByRole("img", { name: "Comments 2" })).toBeTruthy();
  expect(screen.queryByRole("combobox", { name: "Chart metric" })).toBeNull();
  await user.click(mode);
  expect(mode.getAttribute("aria-checked")).toBe("true");
  expect(await screen.findByRole("heading", { name: "Instagram post" })).toBeTruthy();
  const chart: HTMLElement = await screen.findByRole("figure", { name: "Likes" });
  await waitFor(() => expect(chart.querySelector(".post-chart-line")).toBeTruthy());
  const dateLabel: (day: number) => string = (day) =>
    new Date(at(day)).toLocaleDateString("en-US", { month: "short", day: "numeric" });
  expect(within(chart).getByText(dateLabel(-4))).toBeTruthy();
  expect(within(chart).getByText(dateLabel(0))).toBeTruthy();
  await user.selectOptions(screen.getByRole("combobox", { name: "Chart metric" }), "comments");
  expect(screen.getByRole("figure", { name: "Comments" })).toBeTruthy();
  await user.click(mode);
  expect(screen.queryByRole("figure")).toBeNull();
  expect(screen.getByRole("link", { name: "Instagram post" })).toBeTruthy();
  fetcher.mockImplementation(async (path) =>
    String(path).endsWith("/refresh") ? Response.json({ synced: 0 }) : Response.json({ posts: [], next: null }),
  );
  await user.click(screen.getByRole("tab", { name: "TikTok" }));
  expect(await within(screen.getByRole("tabpanel", { name: "TikTok" })).findByText("No posts yet.")).toBeTruthy();
  expect(fetcher.mock.calls.map(([url]) => url)).toEqual([
    "/api/analytics/instagram",
    "/api/analytics/instagram?daily=1",
    "/api/analytics/instagram",
    "/api/analytics/tiktok",
    "/api/analytics/tiktok/refresh",
    "/api/analytics/tiktok",
  ]);
  client.clear();
});

it("loads an empty YouTube dashboard through the app once and reuses saved uploads", async () => {
  vi.spyOn(Date, "now").mockReturnValue(Date.UTC(2025, 0, 5, 12));
  const client: QueryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const user: ReturnType<typeof userEvent.setup> = userEvent.setup();
  let refreshes: number = 0;
  const upload: object = {
    id: "sample",
    title: "Sample upload",
    url: "https://www.youtube.com/watch?v=sample",
    thumbnail: null,
    publishedAt: null,
    counts: { views: 42 },
    history: [],
  };
  vi.stubGlobal("fetch", async (path: string, init?: RequestInit) => {
    if (path === "/api/analytics/youtube/refresh" && init?.method === "POST") {
      refreshes++;
      return Response.json({ synced: 1 });
    }
    if (path === "/api/analytics/youtube?daily=1") {
      return Response.json({
        posts: [
          {
            ...upload,
            publishedAt: Date.UTC(2025, 0, 1, 12),
            daily: [
              { date: "2025-01-01", counts: { views: 3, likes: 3 } },
              { date: "2025-01-02", counts: { views: 1, likes: 1 } },
              { date: "2025-01-04", counts: { views: 0, likes: 0 } },
            ],
            history: [{ at: Date.now(), counts: { views: 42 } }],
          },
        ],
        next: null,
      });
    }
    return Response.json({ posts: path === "/api/analytics/youtube" && refreshes ? [upload] : [], next: null });
  });
  render(
    createElement(
      QueryClientProvider,
      { client },
      createElement(AnalyticsTab, { active: true, status: statusOf(), embedded: true, notify: vi.fn() }),
    ),
  );
  expect(refreshes).toBe(0);
  await user.click(screen.getByRole("tab", { name: "YouTube" }));
  expect(await screen.findByRole("link", { name: "Sample upload" })).toBeTruthy();
  expect(screen.getByRole("img", { name: "Views 42" })).toBeTruthy();
  await user.click(screen.getByRole("tab", { name: "Instagram" }));
  await user.click(screen.getByRole("tab", { name: "YouTube" }));
  await waitFor(() => expect(client.isFetching()).toBe(0));
  await user.click(screen.getByRole("switch", { name: "Details" }));
  const dailyChart: HTMLElement = await screen.findByRole("figure", { name: "Views" });
  expect(dailyChart.querySelector("figcaption")).toBeTruthy();
  expect(dailyChart.querySelector("svg > rect:last-child")).toBeTruthy();
  const selector: HTMLElement = screen.getByRole("combobox", { name: "Chart metric" });
  expect(
    within(selector)
      .getAllByRole("option")
      .map((option) => option.textContent),
  ).toEqual(["Views", "Likes"]);
  await user.selectOptions(selector, "likes");
  const likes: HTMLElement = screen.getByRole("figure", { name: "Likes" });
  expect(Array.from(likes.querySelectorAll("circle title"), (title) => title.textContent)).toEqual([
    "Jan 1, 2025: 3",
    "Jan 2, 2025: 4",
    "Jan 4, 2025: 4",
  ]);
  const path: string = likes.querySelector(".post-chart-line")?.getAttribute("d") ?? "";
  const heights: number[] = path.split(" ").map((point) => Number(point.split(",")[1]));
  expect(heights).toHaveLength(5);
  expect(new Set(heights.slice(1)).size).toBe(1);
  expect(screen.getByText("Jan 4", { selector: "small" })).toBeTruthy();
  expect(screen.getByText("4", { selector: "strong" })).toBeTruthy();
  await user.selectOptions(screen.getByRole("combobox", { name: "Chart metric" }), "views");
  expect(screen.getByRole("figure", { name: "Views" })).toBeTruthy();
  expect(screen.getByText("4", { selector: "strong" })).toBeTruthy();
  expect(refreshes).toBe(1);
  client.clear();
});

it.each([true, false])(
  "updates all platform caches with one request despite a provider error (embedded=%s)",
  async (embedded) => {
    const client: QueryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const user: ReturnType<typeof userEvent.setup> = userEvent.setup();
    const oldPage: string[] = ["api", "/api/analytics/facebook?cursor=12"];
    const notify: Notify = vi.fn();
    const failedPage: string[] = ["api", "/api/analytics/youtube?daily=1"];
    client.setQueryData(oldPage, { posts: [{ id: "old" }] });
    client.setQueryData(failedPage, { pages: [{ posts: [{ id: "saved" }], next: null }], pageParams: [undefined] });
    const posts: string[] = [];
    const reads: string[] = [];
    let finish: () => void = () => {};
    const pending: Promise<void> = new Promise<void>((resolve) => {
      finish = resolve;
    });
    vi.stubGlobal("fetch", async (path: string, init?: RequestInit) => {
      if (init?.method === "POST") {
        posts.push(path);
        await pending;
        const page: object = { posts: [], next: null };
        return Response.json({
          results: [
            {
              platform: "instagram",
              page: {
                posts: [
                  {
                    id: "new",
                    title: "Updated",
                    url: "https://example.test/post",
                    thumbnail: null,
                    publishedAt: null,
                    counts: { likes: 1 },
                    history: [],
                  },
                ],
                next: null,
              },
            },
            { platform: "facebook", page },
            { platform: "youtube", error: "YouTube quota exceeded" },
            { platform: "tiktok", error: "TikTok: Permission denied" },
          ],
        });
      }
      reads.push(path);
      const first: boolean = path.endsWith("instagram");
      const post: object = {
        id: "first",
        title: "First post",
        url: null,
        thumbnail: null,
        publishedAt: null,
        counts: {},
        history: [],
        daily: [],
      };
      return Response.json({
        posts: path.includes("instagram")
          ? first
            ? [post]
            : [post, { ...post, id: "second", title: "Second post" }]
          : [],
        next: path.includes("instagram") ? "12" : null,
      });
    });
    vi.stubGlobal(
      "IntersectionObserver",
      class {
        constructor(private callback: (entries: { isIntersecting: boolean }[]) => void) {}
        observe(): void {
          this.callback([{ isIntersecting: true }]);
          this.callback([{ isIntersecting: true }]);
        }
        disconnect(): void {}
      },
    );
    render(
      createElement(
        QueryClientProvider,
        { client },
        createElement(AnalyticsTab, { active: true, status: statusOf(), embedded, notify }),
      ),
    );
    const button: HTMLButtonElement = await screen.findByRole("button", { name: "Refresh" });
    await screen.findByRole("article", { name: "Second post" });
    expect(screen.getAllByRole("article", { name: "First post" })).toHaveLength(1);
    expect(screen.queryByRole("button", { name: "Next page" })).toBeNull();
    await waitFor(() => expect(button.disabled).toBe(false));
    expect(reads).toEqual(["/api/analytics/instagram", "/api/analytics/instagram?cursor=12"]);
    reads.length = 0;
    await user.click(button);
    expect(button.disabled).toBe(true);
    const progress: HTMLElement = screen.getByRole("progressbar", { name: "Refreshing…" });
    expect(progress.hasAttribute("aria-valuenow")).toBe(false);
    await user.click(button);
    finish();
    expect(await screen.findByRole("link", { name: "Updated" })).toBeTruthy();
    expect(screen.queryByRole("progressbar")).toBeNull();
    expect(button.disabled).toBe(false);
    expect(posts).toEqual(["/api/analytics/refresh"]);
    expect(reads).toEqual([]);
    expect(client.getQueryData(oldPage)).toBeUndefined();
    expect(client.getQueryData(["api", "/api/analytics/instagram?cursor=12"])).toBeUndefined();
    expect(client.getQueryData(failedPage)).toBeTruthy();
    expect(screen.queryByRole("article", { name: "Second post" })).toBeNull();
    expect(client.getQueryData(["api", "/api/analytics/facebook"])).toEqual({
      pages: [{ posts: [], next: null }],
      pageParams: [undefined],
    });
    expect(notify).toHaveBeenCalledWith("YouTube: quota exceeded\nTikTok: Permission denied", "error");
    await user.click(screen.getByRole("tab", { name: "YouTube" }));
    expect(await screen.findByText("YouTube: quota exceeded")).toBeTruthy();
    await waitFor(() => expect(client.isFetching()).toBe(0));
    expect(posts).toEqual(["/api/analytics/refresh"]);
    client.clear();
  },
);

it("identifies the affected Meta platform in dashboard messages and notifications", async () => {
  const client: QueryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const notify: Notify = vi.fn();
  const user: ReturnType<typeof userEvent.setup> = userEvent.setup();
  vi.stubGlobal("fetch", async () => Response.json({ error: "Meta: (#100) Invalid field" }, { status: 502 }));
  render(
    createElement(
      QueryClientProvider,
      { client },
      createElement(AnalyticsTab, { active: true, status: statusOf(), notify }),
    ),
  );
  expect(await screen.findByText("Instagram: (#100) Invalid field")).toBeTruthy();
  expect(notify).toHaveBeenCalledWith("Instagram: (#100) Invalid field", "error");
  await user.click(screen.getByRole("tab", { name: "Facebook" }));
  expect(await screen.findByText("Facebook: (#100) Invalid field")).toBeTruthy();
  expect(notify).toHaveBeenCalledWith("Facebook: (#100) Invalid field", "error");
  client.clear();
});

it.each(["Instagram", "Facebook", "YouTube", "TikTok"])(
  "shows the full %s timeline before the first saved reading",
  async (platform) => {
    const date: (day: number) => number = (day) => new Date(2026, 11, day, 12).getTime();
    vi.spyOn(Date, "now").mockReturnValue(date(21));
    const client: QueryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const user: ReturnType<typeof userEvent.setup> = userEvent.setup();
    vi.stubGlobal("fetch", async () =>
      Response.json({
        posts: [
          {
            id: "post",
            title: "Earlier post",
            url: null,
            thumbnail: null,
            publishedAt: date(10),
            counts: { views: 15 },
            history: [
              { at: date(20), counts: { views: 0 } },
              { at: date(21), counts: { views: 15 } },
            ],
          },
        ],
        next: null,
      }),
    );
    render(
      createElement(
        QueryClientProvider,
        { client },
        createElement(AnalyticsTab, { active: true, status: statusOf(), notify: vi.fn() }),
      ),
    );
    await user.click(screen.getByRole("tab", { name: platform }));
    await user.click(screen.getByRole("switch", { name: "Details" }));
    const chart: HTMLElement = await screen.findByRole("figure", { name: "Views" });
    expect(within(chart).getByText("Dec 10")).toBeTruthy();
    expect(within(chart).getByText("Dec 21")).toBeTruthy();
    expect(within(chart).getByText("No readings before Dec 20, 2026")).toBeTruthy();
    const plot: SVGRectElement = chart.querySelector("svg > rect:last-child")!;
    vi.spyOn(plot, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 0, 110, 100));
    fireEvent.pointerMove(plot, { clientX: 0 });
    expect(chart.querySelector("figcaption")?.textContent).toBe("Dec 10, 2026 · No reading");
    fireEvent.pointerMove(plot, { clientX: 100 });
    expect(chart.querySelector("figcaption")?.textContent).toBe("Dec 20, 2026 · 0");
    client.clear();
  },
);

it("places one value per local date from publication through today", () => {
  const local: (day: number, hour: number) => number = (day, hour) => new Date(2025, 2, day, hour).getTime();
  const points: ReturnType<typeof dailyPoints> = dailyPoints(
    [
      { at: local(8, 20), value: 11 },
      { at: local(8, 10), value: 8 },
      { at: local(10, 9), value: 0 },
    ],
    local(7, 12),
    local(11, 12),
  );
  expect(points).toEqual([
    { day: Date.UTC(2025, 2, 7), value: null },
    { day: Date.UTC(2025, 2, 8), value: 11 },
    { day: Date.UTC(2025, 2, 9), value: 11, carried: true },
    { day: Date.UTC(2025, 2, 10), value: 11 },
    { day: Date.UTC(2025, 2, 11), value: 11, carried: true },
  ]);
});

it("keeps a flat running total across missing and zero days on the Pacific calendar", () => {
  expect(
    dailyPoints(
      [
        { at: Date.UTC(2025, 0, 1), value: 4 },
        { at: Date.UTC(2025, 0, 3), value: 0 },
        { at: Date.UTC(2025, 0, 4), value: 2 },
      ],
      Date.parse("2025-01-02T02:00:00Z"),
      Date.parse("2025-01-05T01:00:00Z"),
      true,
    ),
  ).toEqual([
    { day: Date.UTC(2025, 0, 1), value: 4 },
    { day: Date.UTC(2025, 0, 2), value: 4, carried: true },
    { day: Date.UTC(2025, 0, 3), value: 4 },
    { day: Date.UTC(2025, 0, 4), value: 6 },
  ]);
});
