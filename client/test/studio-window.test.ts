// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, within, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createElement, type JSX, useState } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { StudioWindow } from "@/features/studio/components/studio-window";
import { stageOf } from "@/features/studio/utils/stage";
import type { CandidateView } from "@/features/studio/types";
import { MediaPopupContext } from "@/shared/components/media-popup-context";
import { Steps } from "@/features/studio/components/steps";
import { Stage } from "@/features/studio/utils/stage";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it("marks all four bar segments completed once the item is posted and shows step numbers", () => {
  const { container } = render(createElement(Steps, { stage: Stage.POSTED, latest: 4 }));
  const steps: ReturnType<typeof within> = within(container.querySelector("ol")!);
  expect(steps.getAllByRole("listitem")).toHaveLength(4);
  expect(steps.getAllByRole("listitem", { name: /completed/i })).toHaveLength(4);
  expect(steps.getByRole("listitem", { current: "step" }).textContent).toBe("4Post");
});

function StudioFixture(): JSX.Element {
  const [mediaIndex, setMediaIndex]: [number, (index: number) => void] = useState(0);
  const candidate: CandidateView = {
    id: "idea",
    postId: "post",
    mediaIndex,
    post: null,
    createdAt: 0,
    status: "waiting",
    error: null,
    media: ["/first.jpg", "/second.jpg"].map((url) => ({ type: "IMAGE", url, thumbnailUrl: null })),
    ideas: [null, null],
    results: [],
    hasDiscardedResults: true,
  };
  return createElement(StudioWindow, {
    c: candidate,
    stage: stageOf(candidate, new Set()),
    inPost: new Set<string>(),
    notify: vi.fn(),
    go: vi.fn(),
    status: null,
    position: "1/1",
    onPrev: null,
    onNext: null,
    onClose: vi.fn(),
    onChanged: async () => setMediaIndex(1),
  });
}

it("switches the Studio reference inline and reserves the viewer for the large preview", async () => {
  const user: ReturnType<typeof userEvent.setup> = userEvent.setup();
  const open: () => void = vi.fn();
  const request: typeof fetch = vi.fn(async () => Response.json({}));
  vi.stubGlobal("fetch", request);
  render(
    createElement(
      QueryClientProvider,
      { client: new QueryClient() },
      createElement(MediaPopupContext.Provider, { value: open }, createElement(StudioFixture)),
    ),
  );
  const references: ReturnType<typeof within> = within(screen.getByRole("complementary"));
  await user.click(references.getByRole("button", { pressed: false }));
  await waitFor(() =>
    expect(references.getByRole("button", { pressed: true }).querySelector("img")?.getAttribute("src")).toBe(
      "/second.jpg",
    ),
  );
  expect(request).toHaveBeenCalledWith(
    "/api/candidates/idea",
    expect.objectContaining({ method: "PATCH", body: JSON.stringify({ mediaIndex: 1 }) }),
  );
  expect(open).not.toHaveBeenCalled();
  await user.click(references.getByRole("button", { name: /preview/i }));
  expect(open).toHaveBeenCalledWith(expect.objectContaining({ index: 1 }));
});

it("keeps the latest Studio step accessible when reviewing earlier steps", async () => {
  const user: ReturnType<typeof userEvent.setup> = userEvent.setup();
  vi.stubGlobal("fetch", async () => Response.json({ presets: [], generation: { enabled: false, references: 0 } }));
  render(createElement(QueryClientProvider, { client: new QueryClient() }, createElement(StudioFixture)));
  const steps: ReturnType<typeof within> = within(screen.getByRole("list", { name: /steps/i }));
  const buttons: HTMLElement[] = steps.getAllByRole("button");
  expect(buttons).toHaveLength(4);
  expect(steps.getAllByRole("button", { name: /completed/i })).toHaveLength(2);
  expect(buttons.map((button) => button.hasAttribute("disabled"))).toEqual([false, false, false, true]);
  await user.click(buttons[3]!);
  await user.keyboard("4");
  expect(steps.getByRole("button", { current: "step" })).toBe(buttons[2]);
  await user.keyboard("2");
  expect(steps.getByRole("button", { current: "step" })).toBe(buttons[1]);
  await user.click(screen.getByRole("button", { name: /next: flow images/i }));
  expect(steps.getByRole("button", { current: "step" })).toBe(buttons[2]);
  await user.click(buttons[0]!);
  expect(buttons.map((button) => button.hasAttribute("disabled"))).toEqual([false, false, false, true]);
  await user.keyboard("4");
  expect(steps.getByRole("button", { current: "step" })).toBe(buttons[0]);
  await user.click(buttons[2]!);
  expect(steps.getByRole("button", { current: "step" })).toBe(buttons[2]);
  await user.keyboard("13");
  expect(steps.getByRole("button", { current: "step" })).toBe(buttons[2]);
});
