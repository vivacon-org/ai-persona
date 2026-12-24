// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createElement } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ReferenceVideo } from "@/features/studio/components/reference-video";

afterEach(cleanup);

describe("the video of a Reel", () => {
  const show = (
    props: { file?: File; shared: boolean; downloads?: boolean; writtenFrom?: "video" | "cover" },
    onFile = vi.fn(),
    onLink = vi.fn(),
  ) =>
    render(
      createElement(ReferenceVideo, {
        file: props.file ?? null,
        link: "",
        writtenFrom: props.writtenFrom,
        shared: props.shared,
        downloads: props.downloads ?? false,
        onFile,
        onLink,
      }),
    );

  it("is asked for only when the AI cannot see it", () => {
    expect(show({ shared: true }).container.textContent).toBe("");
    cleanup();
    expect(show({ shared: false, writtenFrom: "video" }).container.textContent).toContain("To rewrite the script");
    cleanup();
    expect(show({ shared: false }).container.textContent).toContain("shares only the cover");
    cleanup();
    expect(show({ shared: true, writtenFrom: "cover" }).container.textContent).toContain("a guess from the cover");
  });

  it("is not asked for when the server downloads it, unless that failed", () => {
    expect(show({ shared: false, downloads: true }).container.textContent).toContain("the app downloads it");
    expect(screen.getByRole("textbox").getAttribute("placeholder")).toContain("Instagram Reel");
    cleanup();
    expect(show({ shared: false, downloads: true, writtenFrom: "cover" }).container.textContent).toContain(
      "could not be downloaded",
    );
  });

  it("can be a link", () => {
    const onLink = vi.fn();
    show({ shared: false }, vi.fn(), onLink);
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "https://www.instagram.com/reel/Abc/" } });
    expect(onLink).toHaveBeenCalledWith("https://www.instagram.com/reel/Abc/");
  });

  it("can be chosen and taken back", async () => {
    const onFile = vi.fn();
    const file: File = new File(["x"], "reel.mp4", { type: "video/mp4" });
    const { container } = show({ shared: false }, onFile);
    await userEvent.upload(container.querySelector<HTMLInputElement>("input[type=file]")!, file);
    expect(onFile).toHaveBeenCalledWith(file);
    cleanup();
    show({ shared: false, file }, onFile);
    await userEvent.click(screen.getByRole("button", { name: "Remove" }));
    expect(onFile).toHaveBeenLastCalledWith(null);
  });
});
