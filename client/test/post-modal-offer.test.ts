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
  status: "draft",
  results: [],
  publishedAt: null,
  createdAt: 1,
  updatedAt: 1,
};

afterEach(() => {
  cleanup();
  queryClient.clear();
  vi.unstubAllGlobals();
});

it("saves a chosen offer at once, with the edits so far, and shows what the server made of the post", async () => {
  const user: ReturnType<typeof userEvent.setup> = userEvent.setup();
  const saved: Partial<Publication>[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (path: string, init?: RequestInit) => {
      if (path === "/api/offers") return Response.json({ offers: [{ id: "lamp", title: "Desk lamp" }] });
      if (init?.method !== "PATCH") return Response.json([]);
      const body: Partial<Publication> = JSON.parse(String(init.body)) as Partial<Publication>;
      saved.push(body);
      return Response.json({ ...pub, ...body, caption: `#ad ${body.caption}`, paidPartnership: true });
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
      onClose: vi.fn(),
      bestHours: [],
    }),
  );
  const paid: HTMLInputElement = screen.getByRole("checkbox", { name: "Paid partnership" });
  expect(screen.getByRole<HTMLInputElement>("checkbox", { name: "AI-generated" }).checked).toBe(true);
  expect(paid.checked).toBe(false);
  await user.type(screen.getByDisplayValue("Evening light"), " in Hanoi");
  await screen.findByRole("option", { name: "Desk lamp" });
  await user.selectOptions(screen.getByLabelText(/^Promotes/), "lamp");
  expect(await screen.findByDisplayValue("#ad Evening light in Hanoi")).toBeTruthy();
  expect(saved).toMatchObject([{ offerId: "lamp", caption: "Evening light in Hanoi", aiLabel: true }]);
  await waitFor(() => expect(paid.checked).toBe(true));
});
