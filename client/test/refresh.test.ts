// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { readFileSync, globSync } from "node:fs";
import { join } from "node:path";
import { createElement, Fragment } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { LogsPanel } from "@/features/settings/components/logs-panel";
import { RefreshBar } from "@/shared/components";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it("shows the same button text and loading bar while it refreshes", async () => {
  vi.stubGlobal("fetch", async () => Response.json([]));
  const user: ReturnType<typeof userEvent.setup> = userEvent.setup();
  render(createElement(LogsPanel, { active: true, notify: vi.fn() }));
  expect(screen.queryByRole("progressbar")).toBeNull();
  await user.click(screen.getByRole("button", { name: "Refresh" }));
  expect(screen.getByRole<HTMLButtonElement>("button", { name: "Refreshing…" }).disabled).toBe(true);
  expect(screen.getByRole("progressbar", { name: "Refreshing…" })).toBeTruthy();
  await waitFor(() => expect(screen.queryByRole("progressbar")).toBeNull());
  expect(screen.getByRole<HTMLButtonElement>("button", { name: "Refresh" }).disabled).toBe(false);
});

it("slides until something of a known total is done, then fills up", () => {
  const bar = (done: number): string | null => {
    render(createElement(Fragment, null, createElement(RefreshBar, { refreshing: true, done, total: 4 })));
    const now: string | null = screen.getByRole("progressbar").getAttribute("aria-valuenow");
    cleanup();
    return now;
  };
  expect([bar(0), bar(1)]).toEqual([null, "1"]);
});

it("has no Refresh button but the shared one", () => {
  const source: string = join(import.meta.dirname, "../src");
  const own: string[] = globSync("**/*.tsx", { cwd: source }).filter(
    (path) =>
      !path.endsWith("refresh-button.tsx") && /I18N_KEYS\.REFRESH\b/.test(readFileSync(join(source, path), "utf8")),
  );
  expect(own).toEqual([]);
});
