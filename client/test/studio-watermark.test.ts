// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, within, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createElement } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { StudioWatermark } from "@/features/watermark/components/studio-watermark";

afterEach(() => {
  cleanup();
  sessionStorage.clear();
  vi.unstubAllGlobals();
});

it("keeps confirmation inline, opens logs and preview separately, and accepts only the retried job", async () => {
  const client: QueryClient = new QueryClient();
  const user = userEvent.setup();
  const onAccepted = vi.fn(async () => {});
  const calls: string[] = [];
  let decided: boolean = false;
  vi.stubGlobal("fetch", async (path: string, init: RequestInit) => {
    const custom: boolean = path.includes("/custom/");
    const id: string = custom ? "script" : "ai";
    if (init.method === "POST") calls.push(path + " " + String(init.body));
    if (path.endsWith("/engine"))
      return Response.json({ available: true, models: [{ id: "test", name: "test", default: true }] });
    if (path.endsWith("/start")) return Response.json({ itemId: id });
    if (path.endsWith("/script-decision")) decided = true;
    if (path.includes("/status?")) {
      const media = { kind: "image", name: "r.jpg", mime: "image/jpeg", bytes: 12 };
      return Response.json({
        items: [
          {
            id,
            media,
            status: decided ? "completed" : "running",
            phase: "Processing",
            progress: 30,
            pendingScriptMatch: decided
              ? null
              : { scriptName: "Gemini", scriptId: "01", version: 2, scriptFile: "01.mjs", message: "Confirm removal?" },
            result: decided ? { ...media, name: "clean.jpg" } : null,
          },
        ],
        logsItemId: id,
        logs: ["Processing image"],
        logOffset: 0,
        logNext: 0,
        logMore: false,
      });
    }
    return Response.json({ ok: true });
  });
  render(
    createElement(
      QueryClientProvider,
      { client },
      createElement(StudioWatermark, {
        resultId: "r",
        file: "results/r.jpg",
        disabled: false,
        onAccepted,
        notify: vi.fn(),
        features: { watermarkGeneralTab: true, watermarkCustomAvailable: true },
      }),
    ),
  );
  const click = async (name: RegExp) => user.click(await screen.findByRole("button", { name }));
  await click(/remove watermark/i);
  await click(/by ai/i);
  await screen.findByText("Confirm removal?");
  expect(screen.getByRole("progressbar")).toBeTruthy();
  await click(/show log/i);
  const dialog: HTMLElement = screen.getByRole("dialog");
  expect(within(dialog).getByRole("progressbar")).toBeTruthy();
  expect(within(dialog).queryByText("Confirm removal?")).toBeNull();
  await user.keyboard("{Escape}");
  await click(/yes.*gemini/i);
  await click(/preview/i);
  expect(screen.getByRole("dialog").querySelector('img[src$="/ai/after"]')).toBeTruthy();
  await user.keyboard("{Escape}");
  await click(/retry/i);
  expect(screen.getByRole("button", { name: /by ai/i })).toBeTruthy();
  await click(/by script/i);
  expect(onAccepted).not.toHaveBeenCalled();
  await click(/^accept$/i);
  await waitFor(() => expect(onAccepted).toHaveBeenCalledOnce());
  expect(calls).toEqual([
    expect.stringContaining("/api/watermark/studio/r/start "),
    expect.stringContaining("/api/watermark/items/ai/script-decision "),
    expect.stringContaining("/api/watermark/custom/studio/r/start "),
    '/api/watermark/custom/studio/r/accept/script {"file":"results/r.jpg"}',
  ]);
  client.clear();
});
