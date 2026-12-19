// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createElement } from "react";
import { afterEach, expect, it } from "vitest";
import { ThemeSelect } from "@/app/theme-select";
import { applyTheme, readTheme, themePreferenceKey } from "@/app/theme";

afterEach(() => {
  cleanup();
  window.localStorage.removeItem(themePreferenceKey);
  applyTheme("default");
});

it("applies and restores theme overrides and returns to the browser theme", async () => {
  const user: ReturnType<typeof userEvent.setup> = userEvent.setup();
  render(createElement(ThemeSelect));
  const theme: HTMLElement = screen.getByRole("combobox", { name: "Theme" });
  expect(theme.getAttribute("aria-expanded")).toBe("false");
  expect(document.documentElement.dataset.theme).toBeUndefined();

  theme.focus();
  await user.keyboard("{ArrowDown}");
  expect(screen.getAllByRole("option").map((option) => option.textContent)).toEqual(["Default", "Light", "Dark"]);
  expect(screen.getByRole("option", { selected: true }).textContent).toBe("Default");
  await user.keyboard("{End}{Escape}");
  expect(theme.getAttribute("aria-expanded")).toBe("false");
  expect(document.activeElement).toBe(theme);
  expect(readTheme()).toBe("default");

  await user.keyboard("{ArrowDown}{End}{Enter}");
  expect(document.documentElement.dataset.theme).toBe("dark");
  expect(readTheme()).toBe("dark");

  cleanup();
  applyTheme(readTheme());
  render(createElement(ThemeSelect));
  const restored: HTMLElement = screen.getByRole("combobox", { name: "Theme" });
  await user.click(restored);
  expect(screen.getByRole("option", { selected: true }).textContent).toBe("Dark");
  await user.click(screen.getByRole("option", { name: "Light" }));
  expect(document.documentElement.dataset.theme).toBe("light");
  expect(readTheme()).toBe("light");

  await user.click(restored);
  await user.click(screen.getByRole("option", { name: "Default" }));
  expect(document.documentElement.dataset.theme).toBeUndefined();
  expect(readTheme()).toBe("default");
});
