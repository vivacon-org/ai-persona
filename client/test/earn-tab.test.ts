// @vitest-environment jsdom
import { QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createElement } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { EarnTab, type Offer, type OffersView } from "@/features/earn";
import { totals } from "@/features/earn/utils/earnings";
import { handleFromName } from "@/features/earn/utils/handle-from-name";
import { queryClient } from "@/shared/api";
import type { TabProps } from "@/shared/types";
import { statusOf } from "./support/status";

const lamp: Offer = {
  id: "lamp",
  kind: "affiliate",
  title: "Desk lamp",
  url: "https://www.shop.example.com/lamp?ref=1",
  details: "",
  code: "",
  shown: true,
  clicks: 7,
  posts: 2,
};
const month: string = new Date().toISOString().slice(0, 7);
const data: OffersView = {
  page: { handle: "anna", title: "Anna", bio: "", published: true },
  offers: [lamp],
  days: [
    { day: `${month}-01`, views: 100, clicks: 5 },
    { day: `${month}-02`, views: 20, clicks: 2 },
  ],
  earnings: [],
  statsDays: 30,
};

afterEach(() => {
  cleanup();
  queryClient.clear();
  vi.unstubAllGlobals();
});

function renderTab(view: OffersView): { calls: string[]; props: TabProps } {
  const calls: string[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (path: string, init?: RequestInit) => {
      if (!init?.method || init.method === "GET") return Response.json(view);
      calls.push(`${init.method} ${path} ${String(init.body ?? "")}`);
      return Response.json(path === "/api/link-page" ? { ...view.page, published: true } : { ok: true });
    }),
  );
  const props: TabProps = {
    notify: vi.fn(),
    go: vi.fn(),
    status: statusOf(),
    counts: null,
    refresh: vi.fn(),
    active: true,
  };
  render(createElement(QueryClientProvider, { client: queryClient }, createElement(EarnTab, props)));
  return { calls, props };
}

it("shows views, clicks and the public address, and keeps currencies apart", async () => {
  renderTab(data);
  expect(await screen.findByText("120")).toBeTruthy();
  expect(screen.getByText(/shop\.example\.com · Clicks: 7 · Posts: 2/)).toBeTruthy();
  expect(screen.getByRole("link", { name: `${location.origin}/p/anna` })).toBeTruthy();
  expect(
    totals([
      { offerId: "a", month, currency: "USD", amount: 1050 },
      { offerId: "b", month, currency: "VND", amount: 15_000_000 },
      { offerId: "b", month, currency: "USD", amount: 50 },
    ]),
  ).toEqual(["₫150,000", "$11.00"]);
});

it("adds an offer and an amount", async () => {
  const user: ReturnType<typeof userEvent.setup> = userEvent.setup();
  const { calls } = renderTab(data);
  await user.click(await screen.findByRole("button", { name: "Add offer" }));
  const dialog: HTMLElement = screen.getByRole("dialog");
  await user.type(within(dialog).getByLabelText("Name of the offer"), "Course");
  await user.selectOptions(within(dialog).getByRole("combobox"), "own");
  await user.type(within(dialog).getByLabelText("Link of the offer"), "https://me.example/course");
  await user.click(within(dialog).getByRole("button", { name: "Save" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  await user.click(screen.getByRole("button", { name: "Add earnings" }));
  await user.type(screen.getByLabelText("Amount"), "12.5");
  await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Save" }));
  await waitFor(() => expect(calls).toHaveLength(2));
  expect(calls[0]).toBe(
    'POST /api/offers {"kind":"own","title":"Course","url":"https://me.example/course","details":"","code":"","shown":true}',
  );
  expect(calls[1]).toMatch(
    /^PUT \/api\/offers\/lamp\/earnings \{"month":"20\d\d-\d\d","currency":"USD","amount":12\.5\}$/,
  );
});

it("suggests an address for a new page from the persona's name", () => {
  expect(handleFromName("Linh Đan ✨")).toBe("linh.dan");
  expect(handleFromName("日本")).toBe("");
});
