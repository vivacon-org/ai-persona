// @vitest-environment jsdom
import { QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createElement } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { InboxTab, type InboxData, type InboxItem } from "@/features/inbox";
import { queryClient } from "@/shared/api";
import type { Status, TabProps } from "@/shared/types";
import { feature, statusOf } from "./support/status";

const item: InboxItem = {
  id: "instagram:c1",
  platform: "instagram",
  kind: "comment",
  permalink: "https://example.test/p/1",
  author: "fan",
  text: "How much is this?",
  intent: "lead",
  status: "open",
  draft: null,
  replyText: null,
  error: null,
  receivedAt: Date.now(),
};
const data: InboxData = {
  items: [item, { ...item, id: "youtube:y1", platform: "youtube", author: "viewer", text: "Nice", intent: "other" }],
  channels: [
    { platform: "instagram", name: "Instagram", canReply: true, canHide: true },
    { platform: "youtube", name: "YouTube", canReply: false, canHide: false },
  ],
  live: false,
  replyLimit: 1000,
};

afterEach(() => {
  cleanup();
  queryClient.clear();
  vi.unstubAllGlobals();
});

function renderTab(fetcher: typeof fetch, status: Status = statusOf()): TabProps {
  vi.stubGlobal("fetch", fetcher);
  const props: TabProps = {
    notify: vi.fn(),
    go: vi.fn(),
    status,
    counts: null,
    refresh: vi.fn(),
    active: true,
  };
  render(createElement(QueryClientProvider, { client: queryClient }, createElement(InboxTab, props)));
  return props;
}

it("drafts with the AI, and sends only when the user presses Send", async () => {
  const user: ReturnType<typeof userEvent.setup> = userEvent.setup();
  const posted: string[] = [];
  const props: TabProps = renderTab(
    vi.fn(async (path, init) => {
      if (init?.method !== "POST") return Response.json(data);
      posted.push(`${String(path)} ${String(init.body ?? "")}`);
      return Response.json({ ...item, draft: "Let me check!" });
    }),
  );
  await user.click(await screen.findByRole("button", { name: "Draft with AI" }));
  const reply: HTMLElement = await screen.findByDisplayValue("Let me check!");
  expect(posted).toEqual(["/api/inbox/instagram%3Ac1/draft "]);
  await user.type(reply, " Soon.");
  await user.click(screen.getByRole("button", { name: "Send reply" }));
  await waitFor(() => expect(posted).toHaveLength(2));
  expect(posted[1]).toBe('/api/inbox/instagram%3Ac1/reply {"text":"Let me check! Soon."}');
  await waitFor(() => expect(props.refresh).toHaveBeenCalled());
});

it("offers no reply box for a read-only connection, and filters by kind and network", async () => {
  const user: ReturnType<typeof userEvent.setup> = userEvent.setup();
  renderTab(vi.fn(async () => Response.json(data)));
  expect(await screen.findByText("This connection can only read comments. Answer on the network itself.")).toBeTruthy();
  expect(screen.getAllByRole("textbox")).toHaveLength(1);
  await user.click(screen.getByRole("button", { name: "YouTube" }));
  expect(screen.queryByText("How much is this?")).toBeNull();
  expect(screen.getByText("Nice")).toBeTruthy();
});

it("sends a user without accounts to Settings", async () => {
  const user: ReturnType<typeof userEvent.setup> = userEvent.setup();
  const props: TabProps = renderTab(
    vi.fn(async () => Response.json({ ...data, items: [], channels: [] })),
    statusOf({}, [feature("inbox", { state: "not_connected" })]),
  );
  await user.click(await screen.findByRole("button", { name: "Open Settings" }));
  expect(props.go).toHaveBeenCalledWith("setup");
});
