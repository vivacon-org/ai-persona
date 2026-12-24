// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { createElement } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { queryClient } from "@/shared/api";
import { PopupMedia } from "@/shared/components/popup-media";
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
