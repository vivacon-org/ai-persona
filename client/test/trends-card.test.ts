// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { TrendsTab } from "@/features/trends";
import { queryClient } from "@/shared/api";
import classes from "@/shared/styles/classes";
import { cleanup, render, screen } from "@testing-library/react";
import { createElement } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { statusOf } from "./support/status";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  queryClient.clear();
});

it("renders Trends card media inside a tall card with a flex-growing media wrapper", async () => {
  vi.stubGlobal("fetch", async (path: string) => {
    if (path === "/api/trends/progress") return Response.json({ running: false });
    return Response.json({
      sources: [
        { id: "account:sample", name: "sample", active: true, kind: "account", nextCursor: null, lastFetchedAt: 1 },
      ],
      trends: [
        {
          id: "post-1",
          sourceId: "account:sample",
          caption: "Sample post",
          username: "sample",
          permalink: "https://instagram.com/p/sample/",
          media: [{ type: "IMAGE", url: "https://cdn.example.com/photo.jpg", thumbnailUrl: null }],
          boost: 2.4,
          perHour: 15,
          mediaType: "IMAGE",
          productType: null,
          likes: 120,
          comments: 8,
          postedAt: 1,
          firstSeenAt: 1,
          lastSeenAt: 1,
          status: "new",
        },
      ],
    });
  });

  render(
    createElement(TrendsTab, {
      active: true,
      notify: vi.fn(),
      go: vi.fn(),
      refresh: vi.fn(),
      status: statusOf(),
      counts: null,
    }),
  );

  const card = await screen.findByRole("article");
  expect(card.classList.contains(classes.tallCard)).toBe(true);
  const mediaWrapper = card.querySelector(`.${classes.mediaBadges}`);
  expect(mediaWrapper).not.toBeNull();
  const media = mediaWrapper?.querySelector(`.${classes.media}`);
  expect(media).not.toBeNull();
  expect(media?.querySelector("img")?.getAttribute("src")).toBe("https://cdn.example.com/photo.jpg");
});

it("keeps .media-badges as a flex column that fills the card above .card-body", () => {
  const scss = readFileSync(resolve(import.meta.dirname, "../src/shared/styles/base.module.scss"), "utf8");
  const match = /\.media-badges\s*\{([\s\S]*?)>\s*\.badge/.exec(scss);
  expect(match?.[1]).toMatch(/\bflex:\s*1\b/);
  expect(match?.[1]).toMatch(/\bmin-height:\s*0\b/);
  expect(match?.[1]).toMatch(/\bdisplay:\s*flex\b/);
});
