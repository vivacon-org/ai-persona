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
