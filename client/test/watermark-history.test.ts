// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createElement } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { HistoryModal } from "@/features/watermark/components/history-modal";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it("lists old attempts page by page and loads a log when asked", async () => {
  const scripts = [
    { id: "neon", name: "Neon corner", scriptFile: "neon.mjs", logCollapses: [] },
  ] as unknown as Parameters<typeof HistoryModal>[0]["scripts"];
  const attempt = {
    itemId: "item",
    kind: "image",
    model: null,
    scriptId: "neon",
    scriptVersion: 2,
    started: 1_000,
    finished: 66_000,
    error: null,
    resultName: null,
  };
  const pages: Record<string, unknown> = {
    "/api/watermark/history": {
      attempts: [
        { ...attempt, id: "2", name: "new.png", status: "completed", resultName: "new_clean.png", removed: false },
      ],
      next: "2",
    },
    "/api/watermark/history?after=2": {
      attempts: [{ ...attempt, id: "1", name: "old.png", status: "failed", error: "Gemini said no", removed: true }],
      next: null,
    },
    "/api/watermark/history/1/logs": {
      logs: ["first line", 'WATERMARK_STEP {"id":"inspect","message":"second line"}'],
    },
  };
  vi.stubGlobal("fetch", async (path: string) => Response.json(pages[path]));
  const user: ReturnType<typeof userEvent.setup> = userEvent.setup();
  render(createElement(HistoryModal, { endpoint: "/api/watermark", scripts, onClose: vi.fn() }));

  const download: HTMLElement = await screen.findByRole("link", { name: "new_clean.png" });
  expect(download.getAttribute("href")).toBe("/api/watermark/media/item/after");
  expect(screen.getByText(/1 min 5 s · Neon corner v2$/)).toBeTruthy();
  await user.click(screen.getByRole("button", { name: "Load more" }));
  expect(await screen.findByText("Gemini said no")).toBeTruthy();
  expect(screen.getByText(/Removed from list/)).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Load more" })).toBeNull();

  await user.click(screen.getByRole("button", { name: "Show log of old.png" }));
  expect((await screen.findByText(/first line/)).textContent).toBe("first line\nsecond line");
  await user.click(screen.getByRole("button", { name: "Hide log of old.png" }));
  expect(screen.queryByText(/first line/)).toBeNull();
});
