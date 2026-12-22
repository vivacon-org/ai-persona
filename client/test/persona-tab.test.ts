// @vitest-environment jsdom
import { QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createElement } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { PersonaTab, type PersonaLibrary } from "@/features/persona";
import { queryClient } from "@/shared/api";
import { feature, statusOf } from "./support/status";
import type { TabProps } from "@/shared/types";

const library: PersonaLibrary = {
  media: [
    {
      id: "m1",
      kind: "image",
      file: "persona/m1.jpg",
      note: "front",
      reference: true,
      width: 800,
      height: 1000,
      bytes: 10,
      createdAt: 1,
    },
    {
      id: "m2",
      kind: "image",
      file: "persona/m2.jpg",
      note: "",
      reference: false,
      width: null,
      height: null,
      bytes: 10,
      createdAt: 2,
    },
  ],
  presets: [
    {
      id: "starter-cozy",
      name: "Cozy",
      emoji: "☕",
      mood: "soft and warm",
      wardrobe: "knitwear",
      setting: "",
      camera: "",
      createdAt: 1,
    },
  ],
  generation: { enabled: false, references: 1 },
  limits: { media: 24, references: 4, presets: 30 },
};

afterEach(() => {
  cleanup();
  queryClient.clear();
  vi.unstubAllGlobals();
});

function renderTab(fetcher: typeof fetch): void {
  vi.stubGlobal("fetch", fetcher);
  const props: TabProps = {
    notify: vi.fn(),
    go: vi.fn(),
    status: statusOf({}, [feature("image-ai", { state: "not_connected" })]),
    counts: null,
    refresh: vi.fn(),
    active: true,
  };
  render(createElement(QueryClientProvider, { client: queryClient }, createElement(PersonaTab, props)));
}

it("shows the character, her gallery and the style presets, and says when no image model is connected", async () => {
  renderTab(
    vi.fn(async (path) =>
      Response.json(
        String(path) === "/api/persona" ? { text: "Name: Celine", look: "green eyes", name: "Celine" } : library,
      ),
    ),
  );
  expect(await screen.findByRole("heading", { name: "☕ Cozy" })).toBeTruthy();
  expect(screen.getByText("knitwear")).toBeTruthy();
  expect(await screen.findByDisplayValue("green eyes")).toBeTruthy();
  expect(screen.getByText("1 of 4 references · 2 of 24 files")).toBeTruthy();
  // The pinned image can be unpinned; the other one can be pinned.
  expect(screen.getAllByRole("button", { name: "Unpin" })).toHaveLength(1);
  expect(screen.getAllByRole("button", { name: "Use as reference" })).toHaveLength(1);
  expect(screen.getByText(/To use this, connect one of these in Settings: Acme\./)).toBeTruthy();
  expect((screen.getByRole("button", { name: "Generate" }) as HTMLButtonElement).disabled).toBe(true);
});

it("creates a preset from the form", async () => {
  const user: ReturnType<typeof userEvent.setup> = userEvent.setup();
  const posted: string[] = [];
  renderTab(
    vi.fn(async (path, init) => {
      if (init?.method === "POST") {
        posted.push(`${String(path)} ${String(init.body)}`);
        return Response.json({ id: "new" });
      }
      return Response.json(String(path) === "/api/persona" ? { text: "", look: "", name: null } : library);
    }),
  );
  await user.click(await screen.findByRole("button", { name: "+ New preset" }));
  const name: HTMLElement = screen.getByPlaceholderText("e.g. Cozy, Joyful, Action");
  const form: HTMLElement = name.closest("form")!;
  await user.type(name, "Rainy day");
  await user.type(screen.getByPlaceholderText("e.g. soft, warm and unhurried"), "moody");
  await user.click(within(form).getByRole("button", { name: "Save" }));
  await waitFor(() => expect(posted).toHaveLength(1));
  expect(posted[0]).toContain("/api/persona/presets");
  expect(JSON.parse(posted[0]!.slice(posted[0]!.indexOf("{")))).toMatchObject({ name: "Rainy day", mood: "moody" });
  // Saved: the form closes.
  await waitFor(() => expect(screen.queryByPlaceholderText("e.g. Cozy, Joyful, Action")).toBeNull());
});
