// @vitest-environment jsdom
import { AnalyticsTab } from "@/features/analytics";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createElement } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { dailyPoints } from "@/features/analytics/components/post-chart";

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
  const fetcher: ReturnType<typeof vi.fn<typeof fetch>> = vi.fn<typeof fetch>().mockResolvedValue(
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
    createElement(QueryClientProvider, { client }, createElement(AnalyticsTab, { active: true, notify: vi.fn() })),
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
  await user.click(screen.getByRole("tab", { name: "TikTok" }));
  expect(within(screen.getByRole("tabpanel", { name: "TikTok" })).getByText("No TikTok posts yet.")).toBeTruthy();
  expect(fetcher.mock.calls.map(([url]) => url)).toEqual(["/api/analytics/instagram"]);
  client.clear();
});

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
    { day: Date.UTC(2025, 2, 9), value: null },
    { day: Date.UTC(2025, 2, 10), value: 0 },
    { day: Date.UTC(2025, 2, 11), value: null },
  ]);
});
