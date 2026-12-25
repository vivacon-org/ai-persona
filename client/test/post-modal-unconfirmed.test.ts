// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createElement } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { PostModal } from "@/features/publishing/components/post-modal";
import type { Publication } from "@/features/publishing/types";
import { queryClient } from "@/shared/api";
import { statusOf } from "./support/status";

const pub: Publication = {
  id: "p1",
  resultIds: ["r1"],
  caption: "Evening light",
  hashtags: [],
  altText: "",
  locationId: null,
  collaborators: [],
  aiLabel: true,
  paidPartnership: false,
  offerId: null,
  platforms: ["instagram"],
  mode: "now",
  scheduledAt: null,
  status: "failed",
  results: [
    {
      platform: "instagram",
      ok: false,
      unconfirmed: true,
      error: "No clear answer came back. Check there before you try again.",
    },
  ],
  publishedAt: null,
  createdAt: 1,
  updatedAt: 1,
};

afterEach(() => {
  cleanup();
  queryClient.clear();
  vi.unstubAllGlobals();
});

/** Opens the post on a server that takes the user's word for it. */
function open(): { onClose: ReturnType<typeof vi.fn>; answers: unknown[] } {
  const answers: unknown[] = [];
  const onClose = vi.fn();
  vi.stubGlobal(
    "fetch",
    vi.fn(async (path: string, init?: RequestInit) => {
      if (path === "/api/offers") return Response.json({ offers: [] });
      if (path !== "/api/publications/p1/settle") return Response.json([]);
      const answer = JSON.parse(String(init?.body)) as { platform: string; online: boolean };
      answers.push(answer);
      return Response.json(
        answer.online
          ? { ...pub, status: "published", results: [{ platform: "instagram", ok: true }] }
          : { ...pub, results: [{ platform: "instagram", ok: false, error: "Not posted" }] },
      );
    }),
  );
  render(
    createElement(PostModal, {
      pub,
      results: [],
      ready: [],
      status: statusOf(),
      go: vi.fn(),
      notify: vi.fn(),
      onClose,
      bestHours: [],
    }),
  );
  return { onClose, answers };
}

it("asks whether the post is online when the network's answer got lost", async () => {
  const user: ReturnType<typeof userEvent.setup> = userEvent.setup();
  const { onClose, answers } = open();
  expect(screen.getByText(/may already be online/)).toBeTruthy();
  await user.click(screen.getByRole("button", { name: "It is not online" }));
  await waitFor(() => expect(screen.queryByText(/may already be online/)).toBeNull());
  expect(answers).toEqual([{ platform: "instagram", online: false }]);
  expect(onClose).not.toHaveBeenCalled();
});

it("closes the post once the user has seen it online", async () => {
  const user: ReturnType<typeof userEvent.setup> = userEvent.setup();
  const { onClose, answers } = open();
  await user.click(screen.getByRole("button", { name: "It is online" }));
  await waitFor(() => expect(onClose).toHaveBeenCalledWith(true));
  expect(answers).toEqual([{ platform: "instagram", online: true }]);
});
