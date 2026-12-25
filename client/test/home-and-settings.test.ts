// @vitest-environment jsdom
import { QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createElement } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { SetupTab } from "@/features/settings";
import { SetupCard } from "@/features/today/components/setup-card";
import { queryClient } from "@/shared/api";
import type { TabProps } from "@/shared/types";
import { feature, provider, statusOf } from "./support/status";

afterEach(() => {
  cleanup();
  queryClient.clear();
  vi.unstubAllGlobals();
  location.hash = "";
});

it("shows what is left to connect as one checklist that leads to Settings", async () => {
  const user: ReturnType<typeof userEvent.setup> = userEvent.setup();
  const go: TabProps["go"] = vi.fn();
  const missing = feature("publish", {
    state: "not_connected",
    providers: [provider("moon", "Moonbook", { connected: false, used: false })],
  });
  render(createElement(SetupCard, { features: [feature("text-ai"), missing], go }));
  expect(screen.getByText("1 of 2 parts of the app are ready.")).toBeTruthy();
  expect(screen.getByTitle("To use this, connect one of these in Settings: Moonbook.").textContent).toBe(
    "Publishing posts",
  );
  await user.click(screen.getByRole("button", { name: "Connect services" }));
  expect(go).toHaveBeenCalledWith("setup");
});

function openSettings(hash: string): void {
  location.hash = hash;
  const integration = {
    category: "social",
    description: "Reads the moon.",
    docsUrl: null,
    capabilities: [],
    enabled: true,
    keys: [{ name: "MOON_KEY", label: "Moon key", secret: true, set: false, hint: null }],
    connection: null,
    connectHint: null,
    browser: null,
    webhook: null,
  };
  vi.stubGlobal("fetch", async (path: string) =>
    Response.json(
      path === "/api/integrations"
        ? [
            { ...integration, id: "moon", name: "Moonbook" },
            { ...integration, id: "sun", name: "Sunbook" },
          ]
        : path === "/api/auth/status"
          ? { loggedIn: true, email: "demo@example.com", personas: [], personaId: null }
          : path === "/api/settings"
            ? { modelsReadable: true, items: [] }
            : path === "/api/logs"
              ? []
              : { sources: [], hashtags: [], growth: [] },
    ),
  );
  const usage = { percent: 10, pausedUntil: null, models: [] };
  const status = statusOf({
    services: [
      { id: "moon", name: "Moonbook", category: "social", connected: true, usage },
      { id: "sun", name: "Sunbook", category: "social", connected: true, usage: { ...usage, pausedUntil: 1 } },
    ],
  });
  render(
    createElement(
      QueryClientProvider,
      { client: queryClient },
      createElement(SetupTab, { active: true, notify: vi.fn(), go: vi.fn(), refresh: vi.fn(), counts: null, status }),
    ),
  );
}

it("shows one group of settings at a time, each with its own address", async () => {
  const user: ReturnType<typeof userEvent.setup> = userEvent.setup();
  openSettings("#setup/account");
  expect(screen.getByRole("tab", { name: "Personas & account", selected: true })).toBeTruthy();
  expect(screen.getByRole("button", { name: "Change password" })).toBeTruthy();
  expect(screen.queryByRole("heading", { name: "Integrations" })).toBeNull();
  await user.click(screen.getByRole("tab", { name: "Trends" }));
  expect(location.hash).toBe("#setup/trends");
  expect(screen.getByRole("heading", { name: "Hashtag budget" })).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Change password" })).toBeNull();
});

it("keeps a working service closed until asked, and opens one that needs attention", async () => {
  const user: ReturnType<typeof userEvent.setup> = userEvent.setup();
  openSettings("#setup");
  const healthy: HTMLElement = await screen.findByRole("button", { name: "Manage: Moonbook" });
  expect(healthy.getAttribute("aria-expanded")).toBe("false");
  expect(screen.getByRole("button", { name: "Manage: Sunbook" }).getAttribute("aria-expanded")).toBe("true");
  expect(screen.getAllByLabelText("MOON_KEY").filter((input) => !input.closest("[hidden]"))).toHaveLength(1);
  await user.click(healthy);
  expect(screen.getAllByLabelText("MOON_KEY").filter((input) => !input.closest("[hidden]"))).toHaveLength(2);
});
