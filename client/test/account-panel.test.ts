// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createElement } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { AccountPanel } from "@/features/settings/components/account-panel";
import { queryClient } from "@/shared/api";

const calls: { path: string; body: unknown }[] = [];
let passwordAnswer: () => Response;
let deletionAnswer: () => Response;
const notify = vi.fn();
let user: ReturnType<typeof userEvent.setup>;

beforeEach(async () => {
  calls.length = 0;
  passwordAnswer = () => Response.json({ ok: true });
  deletionAnswer = () => Response.json({ personas: ["Anna", "Mia"], scheduledPosts: 2, asksCode: true });
  vi.stubGlobal("fetch", async (path: string, init: RequestInit = {}) => {
    calls.push({ path, body: init.body ? JSON.parse(String(init.body)) : null });
    if (path === "/api/auth/status") return Response.json({ loggedIn: true, email: "a@example.com", personas: [] });
    if (path === "/api/auth/two-factor") return Response.json({ enabled: false, recoveryCodesLeft: 0 });
    if (path === "/api/auth/account/deletion") return deletionAnswer();
    return path === "/api/auth/password" ? passwordAnswer() : Response.json({ ok: true });
  });
  user = userEvent.setup();
  render(createElement(AccountPanel, { notify, active: true }));
  await screen.findByText("a@example.com");
});
afterEach(() => {
  cleanup();
  queryClient.clear();
  notify.mockReset();
  vi.unstubAllGlobals();
});

const press = (name: string): Promise<void> => user.click(screen.getAllByRole("button", { name }).at(-1)!);

it("changes the password in a dialog, which stays open and says why when it fails", async () => {
  expect(screen.queryByLabelText("Current password")).toBeNull();
  await press("Change password");
  expect(document.activeElement).toBe(screen.getByLabelText("Current password"));
  await user.keyboard("old password");
  await user.type(screen.getByLabelText("New password"), "new password");
  await user.type(screen.getByLabelText("Repeat the new password"), "other password");
  await press("Change password");
  expect(screen.getByRole("alert").textContent).toBe("The two passwords are not the same.");
  await user.clear(screen.getByLabelText("Repeat the new password"));
  await user.type(screen.getByLabelText("Repeat the new password"), "new password");
  passwordAnswer = () => Response.json({ error: "Wrong password" }, { status: 400 });
  await press("Change password");
  await vi.waitFor(() => expect(screen.getByRole("alert").textContent).toBe("Wrong password"));
  passwordAnswer = () => Response.json({ ok: true });
  await press("Change password");
  await vi.waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(calls.at(-1)).toEqual({
    path: "/api/auth/password",
    body: { current: "old password", next: "new password" },
  });
  expect(notify).toHaveBeenCalledWith("Password changed. Your other devices were logged out.");
});

it("logs out other devices only after the dialog is confirmed", async () => {
  const sent = (): boolean => calls.some(({ path }) => path === "/api/auth/logout-others");
  await press("Log out other devices");
  await press("Cancel");
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(sent()).toBe(false);
  await press("Log out other devices");
  await press("Log out other devices");
  await vi.waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(sent()).toBe(true);
});

it("says what deleting the account takes with it, and asks for password and code", async () => {
  await press("Delete account");
  await screen.findByText(/settings of Anna, Mia\. This cannot be undone/);
  const confirm = screen.getByRole<HTMLButtonElement>("button", { name: "Delete for good" });
  await user.type(screen.getByLabelText("Current password"), "a password");
  expect(confirm.disabled).toBe(true);
  await user.type(screen.getAllByRole("textbox").at(-1)!, "123456");
  expect(confirm.disabled).toBe(false);
  await user.click(confirm);
  expect(calls.find(({ path }) => path === "/api/auth/account/delete")?.body).toEqual({
    password: "a password",
    code: "123456",
  });
});

it("says why the account that runs the server stays", async () => {
  const reason = "This account runs the server, so it cannot be deleted here.";
  deletionAnswer = () => Response.json({ error: reason }, { status: 409 });
  await press("Delete account");
  expect((await screen.findByRole("alert")).textContent).toBe(reason);
  expect(screen.getByRole<HTMLButtonElement>("button", { name: "Delete for good" }).disabled).toBe(true);
});
