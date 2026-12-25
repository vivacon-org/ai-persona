// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createElement } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { BrowserLinkRow } from "@/features/settings/components/browser-link-row";
import type { BrowserLink } from "@/features/settings/types";
import { translateExternalText } from "@/shared/i18n";

const LINK: BrowserLink = {
  linked: false,
  connected: false,
  extension: false,
  paused: null,
  usedToday: 0,
  dailyLimit: 30,
};
const CODE = "https://my-app.example/api/browser#bw_1";

function show(browser: Partial<BrowserLink>, onConnect: () => Promise<string | null> = async () => CODE) {
  const row = (over: Partial<BrowserLink>) =>
    createElement(BrowserLinkRow, { browser: { ...LINK, ...over }, busy: false, onConnect, notify: vi.fn() });
  const { rerender } = render(row(browser));
  return (over: Partial<BrowserLink>): void => rerender(row(over));
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it("tells the risk and the steps before connecting, and shows the code once it is made", async () => {
  const user: ReturnType<typeof userEvent.setup> = userEvent.setup();
  const update = show({});
  expect(screen.getByText(/may limit or close an account that looks automated/)).toBeTruthy();
  expect(screen.getAllByRole("listitem")).toHaveLength(3);
  expect(screen.getByRole("link", { name: "Download the extension" }).getAttribute("href")).toBe(
    "/browser-extension.zip",
  );
  await user.click(screen.getByRole("button", { name: "Connect your browser" }));
  update({ linked: true });
  expect(screen.getByText(CODE)).toBeTruthy();
  expect(screen.getByText("Waiting for the extension")).toBeTruthy();
  update({});
  expect(screen.queryByText(CODE)).toBeNull();
});

it("asks before a new code replaces the one in use", async () => {
  const user: ReturnType<typeof userEvent.setup> = userEvent.setup();
  const onConnect = vi.fn(async () => CODE);
  const ask = vi.fn(() => false);
  vi.stubGlobal("confirm", ask);
  show({ linked: true, connected: true, extension: true, usedToday: 2 }, onConnect);
  expect(screen.getByText("Ready for jobs")).toBeTruthy();
  expect(screen.getByText("2 of 30 jobs used in 24 hours")).toBeTruthy();
  expect(screen.queryAllByRole("listitem")).toHaveLength(0);
  await user.click(screen.getByRole("button", { name: "Make a new code" }));
  expect(ask).toHaveBeenCalledOnce();
  expect(onConnect).not.toHaveBeenCalled();
});

it("says why it stopped, and knows the server's messages about it", () => {
  show({ linked: true, connected: true, paused: "Prove you are human." });
  expect(screen.getByText("Paused: Prove you are human.")).toBeTruthy();
  for (const message of [
    "No Moonbook tab is ready for jobs. Open it in Chrome and turn on the extension in that tab.",
    "Moonbook is paused: Sign in. Look at its tab, then press Resume in the extension.",
    "Moonbook tab connected, 2 of 30 jobs used in 24 hours",
  ])
    expect(translateExternalText(message)).toBe(message);
});
