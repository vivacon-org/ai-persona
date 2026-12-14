// @vitest-environment jsdom
import { I18N_KEYS, changeLanguage, languagePreferenceKey, tr } from "@/shared/i18n";
import { QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createElement } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { App } from "@/app";
import { queryClient } from "@/shared/api";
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

it("switches the sidebar and active tab and saves the selected language", async () => {
  const fetcher: typeof fetch = vi.fn(async (path) => {
    if (path === "/api/auth/status") return Response.json({ needsSetup: false, loggedIn: true });
    if (path === "/api/status") {
      return Response.json({ meta: true, metaUsage: 0, gemini: true, geminiUsage: [], hashtagsThisWeek: 0 });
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
  const icon: SVGElement | null = language.parentElement?.querySelector("svg") ?? null;
  expect(screen.getByRole("heading", { name: "Today" })).toBeTruthy();
  expect(Array.from((language as HTMLSelectElement).options, (option) => option.value)).toEqual(["en-US", "vi"]);
  expect(icon?.getAttribute("aria-hidden")).toBe("true");
  screen.getByRole("button", { name: "Settings" }).focus();
  await user.tab();
  expect(document.activeElement).toBe(language);
  await user.selectOptions(language, "vi");

  expect(await screen.findByRole("combobox", { name: "Ngôn ngữ" })).toBe(language);
  expect(screen.getByRole("heading", { name: "Hôm nay" })).toBeTruthy();
  expect(screen.getByRole("button", { name: "Cài đặt" })).toBeTruthy();
  expect(language.parentElement?.querySelector("svg")).toBe(icon);
  expect(document.documentElement.lang).toBe("vi");
  expect(window.localStorage.getItem(languagePreferenceKey)).toBe("vi");
  expect(tr(I18N_KEYS.ADDED_VALUE1_TO_LIST, { value1: "example.png" })).toBe("Đã thêm example.png vào danh sách");

  await user.selectOptions(language, "en-US");
  await waitFor(() => expect(screen.getByRole("heading", { name: "Today" })).toBeTruthy());
  expect(window.localStorage.getItem(languagePreferenceKey)).toBe("en-US");
});
