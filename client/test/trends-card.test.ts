// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { TrendsTab } from "@/features/trends";
import { queryClient } from "@/shared/api";
import classes from "@/shared/styles/classes";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { createElement } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { statusOf } from "./support/status";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  queryClient.clear();
});

it("renders Trends card media inside a tall card with a flex-growing media wrapper", async () => {
  vi.stubGlobal("fetch", async (path: string) => {
    if (path === "/api/trends/progress") return Response.json({ running: false });
    return Response.json({
      sources: [
        { id: "account:sample", name: "sample", active: true, kind: "account", nextCursor: null, lastFetchedAt: 1 },
      ],
      trends: [
        {
          id: "post-1",
          sourceId: "account:sample",
          caption: "Sample post",
          username: "sample",
          permalink: "https://instagram.com/p/sample/",
          media: [{ type: "IMAGE", url: "https://cdn.example.com/photo.jpg", thumbnailUrl: null }],
          boost: 2.4,
          perHour: 15,
          mediaType: "IMAGE",
          productType: null,
          likes: 120,
          comments: 8,
          postedAt: 1,
          firstSeenAt: 1,
          lastSeenAt: 1,
          status: "new",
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
      status: statusOf(),
      counts: null,
    }),
  );

  const card = await screen.findByRole("article");
  expect(card.classList.contains(classes.tallCard)).toBe(true);
  const mediaWrapper = card.querySelector(`.${classes.mediaBadges}`);
  expect(mediaWrapper).not.toBeNull();
  const media = mediaWrapper?.querySelector(`.${classes.media}`);
  expect(media).not.toBeNull();
  expect(media?.querySelector("img")?.getAttribute("src")).toBe("https://cdn.example.com/photo.jpg");
});

it("keeps .media-badges as a flex column that fills the card above .card-body", () => {
  const scss = readFileSync(resolve(import.meta.dirname, "../src/shared/styles/base.module.scss"), "utf8");
  const match = /\.media-badges\s*\{([\s\S]*?)>\s*\.badge/.exec(scss);
  expect(match?.[1]).toMatch(/\bflex:\s*1\b/);
  expect(match?.[1]).toMatch(/\bmin-height:\s*0\b/);
  expect(match?.[1]).toMatch(/\bdisplay:\s*flex\b/);
});

it("filters Trends with searchable multi-select accounts dropdown, removable chips below filters, and 60/90-day options", async () => {
  const requests: string[] = [];
  vi.stubGlobal("fetch", async (path: string) => {
    requests.push(String(path));
    if (path === "/api/trends/progress") return Response.json({ running: false });
    return Response.json({
      sources: [
        { id: "account:anna", name: "anna", active: true, kind: "account", nextCursor: null, lastFetchedAt: 1 },
        { id: "account:bella", name: "bella", active: true, kind: "account", nextCursor: null, lastFetchedAt: 1 },
        { id: "hashtag:ootd", name: "ootd", active: true, kind: "hashtag", nextCursor: null, lastFetchedAt: 1 },
      ],
      trends: [],
    });
  });

  render(
    createElement(TrendsTab, {
      active: true,
      notify: vi.fn(),
      go: vi.fn(),
      refresh: vi.fn(),
      status: statusOf(),
      counts: null,
    }),
  );

  const accountInput = await screen.findByRole("combobox", { name: "Following accounts" });
  fireEvent.focus(accountInput);
  const listbox = screen.getByRole("listbox", { name: "Following accounts" });
  expect(within(listbox).queryByRole("option", { name: "#ootd" })).toBeNull();

  fireEvent.change(accountInput, { target: { value: "bel" } });
  expect(within(listbox).queryByRole("option", { name: "@anna" })).toBeNull();
  fireEvent.click(within(listbox).getByRole("option", { name: "@bella" }));

  fireEvent.change(accountInput, { target: { value: "" } });
  fireEvent.click(within(listbox).getByRole("option", { name: "@anna" }));

  const chipList = screen.getByRole("list", { name: "Selected accounts" });
  expect(within(chipList).getByText("@bella")).toBeTruthy();
  expect(within(chipList).getByText("@anna")).toBeTruthy();

  const dateSelect = screen.getByRole("combobox", { name: "Date range" });
  fireEvent.change(dateSelect, { target: { value: "60" } });
  await waitFor(() =>
    expect(
      requests.some(
        (url) =>
          url.includes("days=60") && url.includes("source=account%3Abella") && url.includes("source=account%3Aanna"),
      ),
    ).toBe(true),
  );
  fireEvent.change(dateSelect, { target: { value: "90" } });
  await waitFor(() => expect(requests.some((url) => url.includes("days=90"))).toBe(true));

  fireEvent.click(within(chipList).getByRole("button", { name: "Remove @bella" }));
  await waitFor(() => expect(within(chipList).queryByText("@bella")).toBeNull());
  expect(within(chipList).getByText("@anna")).toBeTruthy();
  await waitFor(() => {
    const last = requests.filter((url) => url.startsWith("/api/trends/view")).at(-1) ?? "";
    expect(last).toContain("source=account%3Aanna");
    expect(last).not.toContain("source=account%3Abella");
  });
});
