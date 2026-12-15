// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createElement } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { FileDropZone } from "@/shared/components/file-drop-zone";

afterEach(cleanup);

it("accepts repeated file choices and blocks drops while disabled", async () => {
  const user: ReturnType<typeof userEvent.setup> = userEvent.setup();
  const onFiles: (files: File[]) => void = vi.fn();
  const photo: File = new File(["example"], "image.png", { type: "image/png" });
  const { container, rerender }: ReturnType<typeof render> = render(
    createElement(FileDropZone, { accept: "image/png", children: "Choose files", onFiles }),
  );
  const input: HTMLInputElement = container.querySelector<HTMLInputElement>('input[type="file"]')!;
  await user.upload(input, photo);
  await user.upload(input, photo);
  expect(onFiles).toHaveBeenCalledTimes(2);
  expect(onFiles).toHaveBeenLastCalledWith([photo]);
  expect(input.value).toBe("");

  rerender(createElement(FileDropZone, { accept: "image/png", children: "Choose files", disabled: true, onFiles }));
  const drop: HTMLElement = screen.getByRole("button", { name: "Choose files" });
  expect(drop.getAttribute("aria-disabled")).toBe("true");
  fireEvent.drop(drop, { dataTransfer: { files: [photo] } });
  expect(onFiles).toHaveBeenCalledTimes(2);
});
