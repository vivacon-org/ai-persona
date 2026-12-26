// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { createElement } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { queryClient } from "@/shared/api";
import { MediaPopup } from "@/shared/components/media-popup";
import { PopupMedia } from "@/shared/components/popup-media";
import classes from "@/shared/styles/classes";
import type { MediaItem } from "@/shared/types";
import { postPreviews } from "@/shared/utils";

const reel = (url: string | null): MediaItem => ({ type: "VIDEO", url, thumbnailUrl: "https://cdn.test/cover.jpg" });

describe("the video of a trend post", () => {
  afterEach(() => {
    cleanup();
    queryClient.clear();
    vi.unstubAllGlobals();
  });
  const open = (media: MediaItem[], answer: () => Response) => {
    const asked = vi.fn(async (_url: string) => answer());
    vi.stubGlobal("fetch", asked);
    const item = postPreviews(media, "https://post.test/1", "post 1")[0]!;
    const { container } = render(createElement(PopupMedia, { item }));
    return { asked, video: () => container.querySelector("video") };
  };
  const found = (): Response => Response.json({ url: "https://cdn.test/found.mp4" });

  it("is looked up when the post came with a cover only", async () => {
    const { asked, video } = open([reel(null)], found);
    expect(screen.getByRole("status").textContent).toContain("Loading the video");
    await waitFor(() => expect(video()?.getAttribute("src")).toBe("https://cdn.test/found.mp4"));
    expect(asked).toHaveBeenCalledTimes(1);
    expect(String(asked.mock.calls[0]![0])).toContain("/api/trends/post%201/video");
  });

  it("is looked up once when its link expired, then the cover and the original post are offered", async () => {
    const { asked, video } = open([reel("https://cdn.test/old.mp4")], found);
    expect(asked).not.toHaveBeenCalled();
    fireEvent.error(video()!);
    await waitFor(() => expect(video()?.getAttribute("src")).toBe("https://cdn.test/found.mp4"));
    fireEvent.error(video()!);
    expect(screen.getByRole("status").textContent).toContain("could not be loaded");
    expect(screen.getByRole("link").getAttribute("href")).toBe("https://post.test/1");
    expect(asked).toHaveBeenCalledTimes(1);
  });

  it("falls back to the cover when it cannot be found; carousels are not looked up", async () => {
    open([reel(null)], () => Response.json({ error: "no" }, { status: 503 }));
    await waitFor(() => expect(screen.getByRole("status").textContent).toContain("could not be loaded"));
    expect(screen.getByRole("img").getAttribute("src")).toBe("https://cdn.test/cover.jpg");
    cleanup();
    expect(open([reel(null), reel(null)], found).asked).not.toHaveBeenCalled();
  });
});

describe("media preview modal", () => {
  afterEach(cleanup);

  it("renders without a modal header and uses circular nav and overlay close controls", () => {
    const showModal = vi.fn(function (this: HTMLDialogElement) {
      this.setAttribute("open", "");
    });
    const close = vi.fn(function (this: HTMLDialogElement) {
      this.removeAttribute("open");
    });
    HTMLDialogElement.prototype.showModal = showModal;
    HTMLDialogElement.prototype.close = close;
    const onClose = vi.fn();
    const onChoose = vi.fn();
    const { container } = render(
      createElement(MediaPopup, {
        onClose,
        selection: {
          index: 0,
          items: [
            { type: "IMAGE", url: "https://cdn.test/1.jpg", thumbnailUrl: null, label: "First" },
            { type: "IMAGE", url: "https://cdn.test/2.jpg", thumbnailUrl: null, label: "Second" },
          ],
          action: { label: "Use this", onChoose },
        },
      }),
    );

    expect(container.querySelector("header")).toBeNull();
    const prev = screen.getByRole("button", { name: "Previous media" });
    const next = screen.getByRole("button", { name: "Next media" });
    expect(prev.classList.contains(classes.mediaNav)).toBe(true);
    expect(next.classList.contains(classes.mediaNav)).toBe(true);
    expect(screen.getByText("1/2")).toBeTruthy();

    fireEvent.click(next);
    expect(screen.getByText("2/2")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Use this" }));
    expect(onChoose).toHaveBeenCalledWith(1);
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
