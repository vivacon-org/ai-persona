// @vitest-environment jsdom
import { QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createElement } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { App } from "@/app";
import { PostModal } from "@/features/publishing/components/post-modal";
import type { Publication } from "@/features/publishing/types";
import { PersonasPanel } from "@/features/settings/components/personas-panel";
import { api, personaToName, queryClient, showPersona } from "@/shared/api";
import type { AuthStatus, Persona } from "@/shared/types";
import { statusOf } from "./support/status";

const MELITA: Persona = { id: "p1", name: "Melita" };
const ANNA: Persona = { id: "p2", name: "Anna" };

/** A small server: which persona the session has open, and whether anyone is logged in. */
let server: { loggedIn: boolean; personaId: string; personas: Persona[]; sent: string[]; refusal?: string };

function authStatus(): AuthStatus {
  const { loggedIn, personaId, personas } = server;
  return loggedIn
    ? { loggedIn, email: "me@example.com", signupOpen: true, personaId, personas }
    : { loggedIn, email: null, signupOpen: true, personaId: null, personas: [] };
}

beforeEach(() => {
  server = { loggedIn: true, personaId: MELITA.id, personas: [MELITA, ANNA], sent: [] };
  vi.stubGlobal("fetch", async (path: string, init?: RequestInit) => {
    const shown: string | null = new Headers(init?.headers).get("X-Persona");
    if (init?.method && init.method !== "GET") server.sent.push(`${init.method} ${path} ${String(init.body ?? "")}`);
    if (path === "/api/auth/status") return Response.json(authStatus());
    if (path === "/api/offers") return Response.json({ offers: [] });
    const opened: string | undefined = /^\/api\/personas\/(.+)\/open$/.exec(path)?.[1];
    if (opened) server.personaId = opened;
    if (path.endsWith("/deletion"))
      return server.refusal
        ? Response.json({ error: server.refusal }, { status: 409 })
        : Response.json({ scheduledPosts: 2 });
    if (init?.method === "DELETE") server.personas = server.personas.filter(({ id }) => !path.endsWith(`/${id}`));
    if (path.startsWith("/api/personas")) return Response.json({ ok: true });
    if (!server.loggedIn) return Response.json({ error: "Please log in" }, { status: 401 });
    if (shown && shown !== server.personaId)
      return Response.json({ error: "Another persona", code: "PERSONA_CHANGED" }, { status: 409 });
    if (path === "/api/status") return Response.json(statusOf());
    if (path === "/api/publications/1/check") return Response.json([]);
    if (path === "/api/today") return Response.json({ trends: [], publications: [], insights: [] });
    return Response.json({});
  });
});

afterEach(() => {
  cleanup();
  queryClient.clear();
  server.loggedIn = false;
  showPersona(authStatus());
  vi.unstubAllGlobals();
});

const renderApp = (): void =>
  void render(createElement(QueryClientProvider, { client: queryClient }, createElement(App)));

it("shows no switcher for one persona, only its name", async () => {
  server.personas = [MELITA];
  renderApp();
  expect(await screen.findByText("Melita")).toBeTruthy();
  expect(screen.queryByRole("combobox", { name: "Choose a persona" })).toBeNull();
  expect(personaToName()).toBeNull();
  expect(document.title).toBe("AI Persona");
});

it("shows the open persona in the switcher and the tab title when there are several", async () => {
  renderApp();
  const select: HTMLElement = await screen.findByRole("combobox", { name: "Choose a persona" });
  expect(select.textContent).toContain("Melita");
  expect(document.title).toBe("Melita · AI Persona");
  await userEvent.click(select);
  expect(screen.getAllByRole("option").map((option) => option.textContent)).toEqual(
    expect.arrayContaining(["Melita", "Anna", "+ New persona"]),
  );
});

it("stops a page whose persona was switched in another tab, and can go on with it", async () => {
  renderApp();
  await screen.findByRole("combobox", { name: "Choose a persona" });
  server.personaId = ANNA.id;
  await expect(api("/api/publications/1/submit", { json: { mode: "now" } })).rejects.toThrow("Another persona");
  const dialog: HTMLElement = await screen.findByRole("dialog", { name: "Another persona is open" });
  expect(dialog.textContent).toContain("You opened Anna in another tab. This tab still shows Melita");
  await userEvent.click(screen.getByRole("button", { name: "Go on with Melita" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(server.personaId).toBe(MELITA.id);
  await expect(api("/api/publications/1/submit", { json: { mode: "now" } })).resolves.toEqual({});
});

it("goes to the login page only when the session really ended", async () => {
  renderApp();
  await screen.findByRole("combobox", { name: "Choose a persona" });
  dispatchEvent(new Event("aip:logged-out"));
  await waitFor(() => expect(screen.queryByRole("heading", { name: "Today" })).toBeTruthy());
  expect(screen.queryByRole("heading", { name: "Welcome back" })).toBeNull();
  server.loggedIn = false;
  await expect(api("/api/today")).rejects.toThrow("Please log in");
  expect(await screen.findByRole("heading", { name: "Welcome back" })).toBeTruthy();
});

it("renames a persona in Settings", async () => {
  showPersona(authStatus());
  render(createElement(PersonasPanel, { notify: vi.fn(), active: true }));
  expect(screen.queryByRole("textbox", { name: "Name of the persona" })).toBeNull();
  await userEvent.click(await screen.findByRole("button", { name: "More for Melita" }));
  await userEvent.click(screen.getByRole("menuitem", { name: "Rename" }));
  await userEvent.type(screen.getByRole("textbox", { name: "Name of the persona" }), " Celine");
  await userEvent.click(screen.getByRole("button", { name: "Save name" }));
  await waitFor(() => expect(server.sent).toEqual(['PATCH /api/personas/p1 {"name":"Melita Celine"}']));
  expect(screen.getByRole("button", { name: "Open Anna" })).toBeTruthy();
});

it("deletes another persona only after its name is typed", async () => {
  showPersona(authStatus());
  const notify = vi.fn();
  render(createElement(PersonasPanel, { notify, active: true }));
  await userEvent.click(await screen.findByRole("button", { name: "More for Anna" }));
  await userEvent.click(screen.getByRole("menuitem", { name: "Delete" }));
  const dialog: HTMLElement = await screen.findByRole("dialog", { name: "Delete Anna?" });
  await waitFor(() => expect(dialog.textContent).toContain("Scheduled posts that will never go out: 2"));
  const button = screen.getByRole<HTMLButtonElement>("button", { name: "Delete for good" });
  const name: HTMLElement = screen.getByRole("textbox", { name: "Type Anna to confirm" });
  expect(document.activeElement).toBe(name);
  await userEvent.type(name, "Melita{Enter}");
  expect(button.disabled).toBe(true);
  expect(server.sent).toEqual([]);
  await userEvent.clear(name);
  await userEvent.type(name, "anna ");
  await userEvent.click(button);
  await waitFor(() => expect(notify).toHaveBeenCalledWith("Anna was deleted."));
  expect(server.sent).toEqual(["DELETE /api/personas/p2 "]);
  await waitFor(() => expect(screen.queryByText("Anna")).toBeNull());
  expect(screen.queryByRole("dialog")).toBeNull();
});

it("cannot delete the open persona, and says why the server refuses one", async () => {
  server.refusal = "A post of this persona is going out right now. Try again in a few minutes.";
  showPersona(authStatus());
  render(createElement(PersonasPanel, { notify: vi.fn(), active: true }));
  await userEvent.click(await screen.findByRole("button", { name: "More for Melita" }));
  expect(screen.getByRole<HTMLButtonElement>("menuitem", { name: "Delete" }).disabled).toBe(true);
  expect(screen.getByText("Open another persona first, then delete this one.")).toBeTruthy();
  await userEvent.keyboard("{Escape}");
  expect(screen.queryByRole("menu")).toBeNull();
  await userEvent.click(screen.getByRole("button", { name: "More for Anna" }));
  await userEvent.keyboard("{ArrowDown}{Enter}");
  expect((await screen.findByRole("alert")).textContent).toContain("going out right now");
  expect(screen.queryByRole("button", { name: "Delete for good" })).toBeNull();
  await userEvent.click(screen.getAllByRole("button", { name: "Close" }).at(-1)!);
  expect(screen.queryByRole("dialog")).toBeNull();
});

it("names the persona on the post button when there are several", async () => {
  const pub: Publication = {
    id: "1",
    resultIds: [],
    caption: "",
    hashtags: [],
    altText: "",
    locationId: null,
    collaborators: [],
    aiLabel: true,
    paidPartnership: false,
    offerId: null,
    platforms: ["instagram"],
    mode: "now",
    scheduledAt: null,
    status: "draft",
    results: [],
    publishedAt: null,
    createdAt: 1,
    updatedAt: 1,
  };
  const show = (): void => {
    showPersona(authStatus());
    render(
      createElement(PostModal, {
        pub,
        results: [],
        ready: [],
        status: statusOf(),
        go: vi.fn(),
        notify: vi.fn(),
        onClose: vi.fn(),
        bestHours: [],
      }),
    );
  };
  show();
  expect(await screen.findByRole("button", { name: "Post now as Melita" })).toBeTruthy();
  cleanup();
  server.personas = [MELITA];
  show();
  expect(await screen.findByRole("button", { name: "Post now" })).toBeTruthy();
});
