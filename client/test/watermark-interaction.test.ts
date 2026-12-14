// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createElement } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { WatermarkTab } from "@/features/watermark/components/watermark-tab";
import { queryClient } from "@/shared/api";
import type { Status } from "@/shared/types";

const status: Status = {
  meta: false,
  metaUsage: 0,
  metaPausedUntil: null,
  gemini: false,
  geminiUsage: [],
  hashtagsThisWeek: 0,
  autoPublish: false,
  accountEveryHours: 4,
  hashtagEveryHours: 6,
  accountPriority: 50,
  quotaResetsAt: 0,
  features: { watermarkGeneralTab: true, watermarkCustomAvailable: true },
};

afterEach(() => {
  cleanup();
  queryClient.clear();
  vi.unstubAllGlobals();
});

it("switches watermark modes with the keyboard and lets the user select Gemini v1", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => new Response(JSON.stringify({ supported: true, items: [] }))),
  );
  const user: ReturnType<typeof userEvent.setup> = userEvent.setup();
  render(
    createElement(WatermarkTab, { status, counts: null, active: true, notify: vi.fn(), go: vi.fn(), refresh: vi.fn() }),
  );
  const general: HTMLElement = screen.getByRole("tab", { name: "General" });
  general.focus();
  await user.keyboard("{ArrowRight}");
  const custom: HTMLElement = screen.getByRole("tab", { name: "Custom", selected: true });
  expect(document.activeElement).toBe(custom);
  const version: HTMLSelectElement = screen.getByRole<HTMLSelectElement>("combobox", { name: "Version" });
  expect(version.value).toBe("2");
  await user.selectOptions(version, "1");
  await waitFor(() => expect(version.value).toBe("1"));
});
