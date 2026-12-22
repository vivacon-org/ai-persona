// @vitest-environment jsdom
import { QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createElement } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { AnalyticsTab } from "@/features/analytics";
import { FeaturesPanel } from "@/features/settings/components/features-panel";
import { queryClient } from "@/shared/api";
import type { Feature, Status, TabProps } from "@/shared/types";
import { limitItems } from "@/shared/utils";
import { feature, provider, statusOf } from "./support/status";

afterEach(() => {
  cleanup();
  queryClient.clear();
  vi.unstubAllGlobals();
});

function renderPanel(status: Status): { saved: string[]; refresh: TabProps["refresh"] } {
  const saved: string[] = [];
  const refresh: TabProps["refresh"] = vi.fn();
  vi.stubGlobal("fetch", async (path: string, init?: RequestInit) => {
    saved.push(`${init?.method} ${path} ${String(init?.body)}`);
    return Response.json({ ok: true });
  });
  render(createElement(FeaturesPanel, { notify: vi.fn(), status, refresh }));
  return { saved, refresh };
}

it("lets the user pick one provider for a single job, or leave it automatic", async () => {
  const user: ReturnType<typeof userEvent.setup> = userEvent.setup();
  const textAi: Feature = feature("text-ai", {
    providers: [provider("one", "Writer One"), provider("two", "Writer Two", { used: false })],
  });
  const { saved, refresh } = renderPanel(statusOf({}, [textAi]));
  const select: HTMLElement = screen.getByRole("combobox", { name: "Prompts, captions and replies (AI)" });
  expect(screen.getByRole("option", { name: "Automatic (Writer One)", selected: true })).toBeTruthy();
  await user.selectOptions(select, "two");
  await waitFor(() => expect(refresh).toHaveBeenCalled());
  expect(saved).toEqual(['PUT /api/features/text-ai {"providers":["two"]}']);
});

it("lets the user leave a network's provider out, but never the last one", async () => {
  const user: ReturnType<typeof userEvent.setup> = userEvent.setup();
  const publish: Feature = feature("publish", {
    providers: [provider("moon", "Moonbook"), provider("sun", "Sunbook")],
  });
  const inbox: Feature = feature("inbox", {
    chosen: true,
    providers: [provider("star", "Starbook"), provider("sky", "Skybook", { used: false })],
  });
  const { saved } = renderPanel(statusOf({}, [publish, inbox]));
  await user.click(screen.getByRole("checkbox", { name: "Sunbook" }));
  await waitFor(() => expect(saved).toEqual(['PUT /api/features/publish {"providers":["moon"]}']));
  expect(screen.getByRole<HTMLInputElement>("checkbox", { name: "Starbook" }).disabled).toBe(true);
  await user.click(screen.getByRole("checkbox", { name: "Skybook" }));
  await waitFor(() => expect(saved[1]).toBe('PUT /api/features/inbox {"providers":null}'));
});

it("says what to connect when a part has no provider, and never swaps a chosen one silently", () => {
  const imageAi: Feature = feature("image-ai", {
    state: "not_connected",
    providers: [
      provider("one", "Painter One", { connected: false, used: false }),
      provider("two", "Painter Two", { connected: false, used: false }),
    ],
  });
  const textAi: Feature = feature("text-ai", {
    state: "choice_unavailable",
    chosen: true,
    providers: [provider("one", "Writer One", { used: false }), provider("two", "Writer Two", { connected: false })],
  });
  const status: Status = statusOf({}, [imageAi, textAi]);
  renderPanel(status);
  const missing: string = "To use this, connect one of these in Settings: Painter One, Painter Two.";
  const chosen: string =
    "Writer Two is chosen for this but is not connected. Connect it, or choose another provider in Settings.";
  expect(screen.getByText(missing)).toBeTruthy();
  expect(screen.getByText(chosen)).toBeTruthy();
  const alerts: string[] = limitItems(status)
    .filter((item) => item.level === "bad")
    .map((item) => item.note ?? "");
  expect(alerts).toEqual([chosen, missing]);
});

it("shows the networks the server offers, whatever they are, and does not call one that is not connected", async () => {
  const user: ReturnType<typeof userEvent.setup> = userEvent.setup();
  const calls: string[] = [];
  vi.stubGlobal("fetch", async (path: string) => {
    calls.push(path);
    return Response.json({ posts: [], next: null });
  });
  const go: TabProps["go"] = vi.fn();
  const analytics: Feature = feature("analytics", {
    networks: [
      { id: "moonbook", name: "Moonbook", connected: false },
      { id: "sunbook", name: "Sunbook", connected: true },
    ],
  });
  render(
    createElement(
      QueryClientProvider,
      { client: queryClient },
      createElement(AnalyticsTab, { active: true, notify: vi.fn(), go, status: statusOf({}, [analytics]) }),
    ),
  );
  expect(screen.getAllByRole("tab").map((tab) => tab.textContent)).toEqual(["Moonbook", "Sunbook"]);
  expect(screen.getByRole("tab", { name: "Sunbook", selected: true })).toBeTruthy();
  await user.click(screen.getByRole("tab", { name: "Moonbook" }));
  expect(await screen.findByText(/Moonbook is not connected yet\./)).toBeTruthy();
  await user.click(screen.getByRole("button", { name: "Open Settings" }));
  expect(go).toHaveBeenCalledWith("setup");
  expect(calls).not.toContain("/api/analytics/moonbook/refresh");
});
