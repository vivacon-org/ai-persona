// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createElement } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { StoragePanel } from "@/features/settings/components/storage-panel";
import type { StorageView, StoredFile } from "@/features/settings/types";
import { queryClient } from "@/shared/api";

const MB = 1024 * 1024;
const file = (name: string, megabytes: number, more: Partial<StoredFile> = {}): StoredFile => ({
  file: `results/${name}.jpg`,
  bytes: megabytes * MB,
  createdAt: 1,
  source: "studio",
  discarded: false,
  reference: false,
  post: null,
  ...more,
});
const calls: { path: string; body: unknown }[] = [];
const notify = vi.fn();
let answer: { deleted: number; kept: number };
let user: ReturnType<typeof userEvent.setup>;

beforeEach(async () => {
  calls.length = 0;
  answer = { deleted: 2, kept: 0 };
  const view: StorageView = {
    usedBytes: 100 * MB,
    personaBytes: 60 * MB,
    limitBytes: 250 * MB,
    files: [file("a", 30), file("b", 20, { post: "waiting" })],
    next: "20:b",
  };
  vi.stubGlobal("fetch", async (path: string, init: RequestInit = {}) => {
    calls.push({ path, body: init.body ? JSON.parse(String(init.body)) : null });
    if (path === "/api/storage/delete") return Response.json(answer);
    // The second page repeats a file, as after an upload in between.
    return Response.json(
      path === "/api/storage" ? view : { ...view, files: [file("a", 30), file("c", 10)], next: null },
    );
  });
  user = userEvent.setup();
  render(createElement(StoragePanel, { notify, active: true }));
  await screen.findByText("30.0 MB");
});
afterEach(() => {
  cleanup();
  queryClient.clear();
  notify.mockReset();
  vi.unstubAllGlobals();
});

const boxes = (): HTMLInputElement[] => screen.getAllByRole<HTMLInputElement>("checkbox");
const press = (name: string): Promise<void> => user.click(screen.getAllByRole("button", { name }).at(-1)!);

it("shows what is used, and does not offer files that an unpublished post needs", () => {
  expect(screen.getByText(/This persona uses 60.0 MB/)).toBeTruthy();
  expect(boxes().map(({ disabled }) => disabled)).toEqual([false, true]);
  expect(screen.getByText("In an unpublished post")).toBeTruthy();
  expect(screen.getByRole<HTMLButtonElement>("button", { name: "Delete files" }).disabled).toBe(true);
});

it("deletes the chosen files of all loaded pages after asking", async () => {
  await press("Load more");
  await screen.findByText("10.0 MB");
  expect(boxes()).toHaveLength(3);
  await user.click(boxes()[0]!);
  await user.click(boxes()[2]!);
  expect(screen.getByText("2 chosen · 40.0 MB")).toBeTruthy();
  await press("Delete files");
  expect(calls.filter(({ path }) => path === "/api/storage/delete")).toEqual([]);
  await press("Delete files");
  expect(calls.find(({ path }) => path === "/api/storage/delete")?.body).toEqual({
    files: ["results/a.jpg", "results/c.jpg"],
  });
  expect(notify).toHaveBeenCalledWith("Files deleted: 2", "ok");
  expect(screen.queryByRole("dialog")).toBeNull();
});

it("says so when not everything could be deleted", async () => {
  answer = { deleted: 0, kept: 1 };
  await user.click(boxes()[0]!);
  await press("Delete files");
  await press("Delete files");
  expect(notify).toHaveBeenCalledWith(expect.stringContaining("Files deleted: 0 of 1."), "error");
});
