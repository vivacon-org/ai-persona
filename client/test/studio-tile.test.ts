// @vitest-environment jsdom
import { cleanup, render, screen, within } from "@testing-library/react";
import { createElement } from "react";
import { afterEach, expect, it } from "vitest";
import { StudioTile } from "@/features/studio/components/studio-tile";
import { Stage } from "@/features/studio/utils/stage";
import type { CandidateView } from "@/features/studio/types";

afterEach(cleanup);

function tile(references: number, results: number): ReturnType<typeof createElement> {
  const c: CandidateView = {
    id: "idea",
    postId: "post",
    mediaIndex: references - 1,
    post: null,
    createdAt: 0,
    status: "waiting",
    error: null,
    media: ["/one.jpg", "/two.jpg"].slice(0, references).map((url) => ({ type: "IMAGE", url, thumbnailUrl: null })),
    ideas: Array.from({ length: references }, () => null),
    results: Array.from({ length: results }, (_, i) => ({
      id: String(i),
      file: i + ".jpg",
      candidateId: "idea",
      mediaIndex: 0,
      status: "pending",
      createdAt: i,
    })),
  };
  return createElement(StudioTile, { c, stage: Stage.PROMPT, onOpen: () => {}, onDiscard: () => {} });
}

it("keeps the empty current card in front of the selected reference", () => {
  render(tile(2, 0));
  const back: HTMLElement = screen.getByRole("group", { name: "Following media" });
  const front: HTMLElement = screen.getByRole("group", { name: "Current media" });
  expect(back.nextElementSibling).toBe(front);
  expect(back.querySelector("img")?.getAttribute("src")).toBe("/two.jpg");
  expect(within(back).getByText("2")).toBeTruthy();
  expect(within(front).getByText("Empty")).toBeTruthy();
});

it("indicates multiple media independently for each layer", () => {
  const view: ReturnType<typeof render> = render(tile(1, 2));
  expect(within(screen.getByRole("group", { name: "Following media" })).queryByText("2")).toBeNull();
  expect(within(screen.getByRole("group", { name: "Current media" })).getByText("2")).toBeTruthy();
  view.rerender(tile(2, 2));
  expect(within(screen.getByRole("group", { name: "Following media" })).getByText("2")).toBeTruthy();
});
