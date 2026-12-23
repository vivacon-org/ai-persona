// @vitest-environment jsdom
import { QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createElement } from "react";
import { afterEach, beforeEach, expect, it, vi, type Mock } from "vitest";
import { IntegrationsPanel } from "@/features/settings/components/integrations-panel";
import { queryClient } from "@/shared/api";
import type { Notify } from "@/shared/types";
import { reportConnection } from "@/shared/utils";

const CONSENT: string = "https://provider.example/consent";
let account: { id: string; name: string } | null;
let startStatus: number;

beforeEach(() => {
  account = null;
  startStatus = 200;
  vi.stubGlobal("fetch", async (path: string) =>
    path === "/api/connections/moon/start"
      ? Response.json(startStatus === 200 ? { url: CONSENT } : { error: "Not set up." }, { status: startStatus })
      : Response.json([
          {
            id: "moon",
            name: "Moonbook",
            category: "social",
            description: "Reads the moon.",
            docsUrl: null,
            capabilities: [],
            enabled: true,
            keys: [],
            connection: { provider: "moon", configured: true, canRemove: Boolean(account), account },
            connectHint: null,
            webhook: null,
          },
        ]),
  );
});
afterEach(() => {
  cleanup();
  queryClient.clear();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function openedWindow(): { document: Document; location: { replace: ReturnType<typeof vi.fn> }; close: () => void } {
  return {
    document: document.implementation.createHTMLDocument(),
    location: { replace: vi.fn() },
    close: vi.fn(),
  };
}

async function connect(): Promise<{ notify: Mock<Notify>; refresh: Mock<() => void> }> {
  const user: ReturnType<typeof userEvent.setup> = userEvent.setup();
  const notify: Mock<Notify> = vi.fn<Notify>();
  const refresh: Mock<() => void> = vi.fn<() => void>();
  render(
    createElement(
      QueryClientProvider,
      { client: queryClient },
      createElement(IntegrationsPanel, { notify, refresh, active: true, status: null }),
    ),
  );
  await user.click(await screen.findByRole("button", { name: "Set up: Moonbook" }));
  await user.click(screen.getByRole("button", { name: "Connect" }));
  return { notify, refresh };
}

it("signs in to a provider in its own window and shows the account when that window reports back", async () => {
  const opened = openedWindow();
  vi.spyOn(window, "open").mockReturnValue(opened as unknown as Window);
  const { notify, refresh } = await connect();
  await waitFor(() => expect(opened.location.replace).toHaveBeenCalledWith(CONSENT));

  account = { id: "1", name: "Luna" };
  expect(await reportConnection("linked")).toBe(true);
  await waitFor(() => expect(notify).toHaveBeenCalledWith("Account linked.", "ok"));
  expect(await screen.findByText("Luna")).toBeTruthy();
  expect(refresh).toHaveBeenCalledOnce();
  // Nobody waits any more: a later return is an ordinary page of the app.
  expect(await reportConnection("linked")).toBe(false);
});

it("closes the window again when the sign-in cannot start", async () => {
  startStatus = 503;
  const opened = openedWindow();
  vi.spyOn(window, "open").mockReturnValue(opened as unknown as Window);
  const { notify } = await connect();
  await waitFor(() => expect(notify).toHaveBeenCalledWith("Not set up.", "error"));
  expect(opened.close).toHaveBeenCalledOnce();
  expect(opened.location.replace).not.toHaveBeenCalled();
});
