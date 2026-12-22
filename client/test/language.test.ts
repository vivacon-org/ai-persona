// @vitest-environment jsdom
import { I18N_KEYS, changeLanguage, languagePreferenceKey, tr } from "@/shared/i18n";
import { QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createElement } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { App } from "@/app";
import { queryClient } from "@/shared/api";
import { statusOf } from "./support/status";
import english from "@/shared/i18n/en-us.json";
import vietnamese from "@/shared/i18n/vi.json";

afterEach(async () => {
  cleanup();
  queryClient.clear();
  vi.unstubAllGlobals();
  await changeLanguage("en-US");
  window.localStorage.removeItem(languagePreferenceKey);
});

it("ships complete English and Vietnamese catalogs", () => {
  expect(Object.keys(english).sort()).toEqual(Object.keys(vietnamese).sort());
  expect(Object.values(vietnamese).every((value) => value.trim().length > 0)).toBe(true);
});

it("switches languages from the collapsed sidebar and saves the preference", async () => {
  const fetcher: typeof fetch = vi.fn(async (path) => {
    if (path === "/api/auth/status")
      return Response.json({
        loggedIn: true,
        email: "owner@example.com",
        signupOpen: true,
        personaId: "p1",
        personas: [{ id: "p1", name: "Melita" }],
      });
    if (path === "/api/status") {
      return Response.json(statusOf());
    }
    if (path === "/api/today") return Response.json({ trends: [], publications: [], insights: [] });
    if (path === "/api/trends/progress") return Response.json({ running: false, summary: null });
    return Response.json({});
  });
  vi.stubGlobal("fetch", fetcher);
  vi.stubGlobal(
    "IntersectionObserver",
    class {
      observe(): void {}
      disconnect(): void {}
    },
  );
  const user: ReturnType<typeof userEvent.setup> = userEvent.setup();
  render(createElement(QueryClientProvider, { client: queryClient }, createElement(App)));

  const language: HTMLElement = await screen.findByRole("combobox", { name: "Language" });
  const icon: SVGElement | null = language.querySelector("svg");
  expect(screen.getByRole("heading", { name: "Today" })).toBeTruthy();
  expect(icon?.getAttribute("aria-hidden")).toBe("true");
  const toggle: HTMLElement = screen.getByRole("button", { name: "Collapse sidebar" });
  await user.click(toggle);
  expect(toggle.getAttribute("aria-expanded")).toBe("false");
  expect(language.querySelector(".app-dropdown-compact")?.textContent).toBe("US");
  screen.getByRole("button", { name: "Settings" }).focus();
  await user.tab();
  expect(document.activeElement).toBe(language);
  await user.click(language);
  expect(screen.getByRole("option", { name: "English (US)", selected: true })).toBeTruthy();
  await user.click(screen.getByRole("option", { name: "Tiếng Việt" }));

  const theme: HTMLElement = await screen.findByRole("combobox", { name: "Chủ đề" });
  await user.click(theme);
  const themeOptions: HTMLElement[] = within(screen.getByRole("listbox", { name: "Chủ đề" })).getAllByRole("option");
  expect(themeOptions.map((option) => option.textContent)).toEqual(["Mặc định", "Sáng", "Tối"]);
  expect(await screen.findByRole("combobox", { name: "Ngôn ngữ" })).toBe(language);
  expect(screen.getByRole("heading", { name: "Hôm nay" })).toBeTruthy();
  expect(screen.getByRole("button", { name: "Cài đặt" })).toBeTruthy();
  expect(language.querySelector("svg")).toBe(icon);
  expect(language.querySelector(".app-dropdown-compact")?.textContent).toBe("VN");
  expect(document.documentElement.lang).toBe("vi");
  expect(window.localStorage.getItem(languagePreferenceKey)).toBe("vi");
  expect(tr(I18N_KEYS.ADDED_VALUE1_TO_LIST, { value1: "example.png" })).toBe("Đã thêm example.png vào danh sách");

  await user.click(language);
  expect(screen.queryByRole("listbox", { name: "Chủ đề" })).toBeNull();
  await user.click(screen.getByRole("option", { name: "English (US)" }));
  await waitFor(() => expect(screen.getByRole("heading", { name: "Today" })).toBeTruthy());
  expect(screen.getByRole("combobox", { name: "Theme" })).toBe(theme);
  expect(window.localStorage.getItem(languagePreferenceKey)).toBe("en-US");
});
