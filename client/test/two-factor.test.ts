// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createElement } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { Login } from "@/app/login";
import { TwoFactorSettings } from "@/features/settings/components/two-factor-settings";
import { queryClient } from "@/shared/api";

type Call = { path: string; body: unknown };

/** Answers each path; a function answer can change over time. */
function stubServer(answers: Record<string, () => Response>): Call[] {
  const calls: Call[] = [];
  vi.stubGlobal("fetch", async (path: string, init: RequestInit = {}) => {
    calls.push({ path, body: init.body ? JSON.parse(String(init.body)) : null });
    return answers[path]?.() ?? Response.json({ error: "Not found" }, { status: 404 });
  });
  return calls;
}

afterEach(() => {
  cleanup();
  queryClient.clear();
  vi.unstubAllGlobals();
});

it("asks for the code after the password, and is logged in only then", async () => {
  const user: ReturnType<typeof userEvent.setup> = userEvent.setup();
  const onDone = vi.fn();
  let right: boolean = false;
  const calls: Call[] = stubServer({
    "/api/auth/login": () => Response.json({ ok: false, challenge: "the-challenge" }),
    "/api/auth/login/code": () =>
      right ? Response.json({ ok: true }) : Response.json({ error: "Wrong code" }, { status: 400 }),
  });
  const auth = { loggedIn: false, email: null, signupOpen: true, personaId: null, personas: [] };
  render(createElement(Login, { auth, onDone }));
  await user.type(screen.getByLabelText("Email"), "a@example.com");
  await user.type(screen.getByLabelText("Password"), "a password");
  await user.click(screen.getByRole("button", { name: "Log in" }));
  const field: HTMLElement = await screen.findByLabelText("Code from the app, or a recovery code");
  expect(onDone).not.toHaveBeenCalled();
  await user.type(field, "111111");
  await user.click(screen.getByRole("button", { name: "Log in" }));
  expect((await screen.findByRole("alert")).textContent).toBe("Wrong code");
  right = true;
  await user.type(field, "222222");
  await user.click(screen.getByRole("button", { name: "Log in" }));
  await vi.waitFor(() => expect(onDone).toHaveBeenCalledOnce());
  expect(calls.at(-1)?.body).toEqual({ challenge: "the-challenge", code: "222222" });
});

it("turns two-factor login on: password, QR code, first code, recovery codes", async () => {
  const user: ReturnType<typeof userEvent.setup> = userEvent.setup();
  let enabled: boolean = false;
  stubServer({
    "/api/auth/two-factor": () => Response.json({ enabled, recoveryCodesLeft: enabled ? 2 : 0 }),
    "/api/auth/two-factor/setup": () => Response.json({ secret: "ABCDEFGH", uri: "otpauth://totp/x?secret=ABCDEFGH" }),
    "/api/auth/two-factor/enable": () => {
      enabled = true;
      return Response.json({ recoveryCodes: ["AAAAA-BBBBB", "CCCCC-DDDDD"] });
    },
  });
  render(createElement(TwoFactorSettings, { notify: vi.fn(), active: true }));
  await user.click(await screen.findByRole("button", { name: "Turn on two-factor login" }));
  await user.type(screen.getByLabelText("Current password"), "a password");
  await user.click(screen.getByRole("button", { name: "Continue" }));
  expect(await screen.findByTitle("QR code for the authenticator app")).toBeTruthy();
  expect(screen.getByText("ABCD EFGH")).toBeTruthy();
  await user.type(screen.getByLabelText("Code from the app"), "123456");
  await user.click(screen.getByRole("button", { name: "Continue" }));
  expect(await screen.findByText(/AAAAA-BBBBB/)).toBeTruthy();
  await user.click(screen.getByRole("button", { name: "I saved them" }));
  expect(screen.queryByText(/AAAAA-BBBBB/)).toBeNull();
  expect(screen.getByText("Recovery codes left: 2")).toBeTruthy();
});
