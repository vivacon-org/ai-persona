// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createElement } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { Modal } from "@/shared/components";

afterEach(cleanup);

it("focuses the top dialog and closes only that dialog on Escape", async () => {
  const user: ReturnType<typeof userEvent.setup> = userEvent.setup();
  const closeParent: () => void = vi.fn();
  const closeChild: () => void = vi.fn();
  render(
    createElement(
      "div",
      null,
      createElement(Modal, {
        title: "Parent",
        onClose: closeParent,
        children: createElement("button", null, "Parent action"),
      }),
      createElement(Modal, {
        title: "Child",
        onClose: closeChild,
        children: createElement("button", null, "Child action"),
      }),
    ),
  );

  expect(document.activeElement).toBe(screen.getByRole("button", { name: "Child action" }));
  await user.keyboard("{Escape}");
  expect(closeChild).toHaveBeenCalledOnce();
  expect(closeParent).not.toHaveBeenCalled();
});

it("blocks dismissal while busy and lets Escape cancel an inner edit", async () => {
  const user: ReturnType<typeof userEvent.setup> = userEvent.setup();
  const close: () => void = vi.fn();
  const cancelEdit: () => void = vi.fn();
  const props: Parameters<typeof Modal>[0] = {
    title: "Manage scripts",
    onClose: close,
    onEscape: cancelEdit,
    children: createElement("input", { "aria-label": "Script name" }),
  };
  const rendered: ReturnType<typeof render> = render(createElement(Modal, { ...props, dismissible: false }));
  const backdrop: HTMLElement = screen.getByRole("dialog").parentElement!;

  await user.keyboard("{Escape}");
  await user.click(backdrop);
  expect(close).not.toHaveBeenCalled();
  expect(cancelEdit).not.toHaveBeenCalled();

  rendered.rerender(createElement(Modal, props));
  await user.keyboard("{Escape}");
  expect(cancelEdit).toHaveBeenCalledOnce();
  expect(close).not.toHaveBeenCalled();
  await user.click(backdrop);
  expect(close).toHaveBeenCalledOnce();
});
