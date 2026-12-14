import { afterEach, expect, it, vi } from "vitest";
import { api, queryClient } from "@/shared/api";

type Result = { value: number };

afterEach(() => {
  queryClient.clear();
  vi.unstubAllGlobals();
});

it("shares simultaneous GETs and reloads data after a mutation", async () => {
  let value: number = 1;
  const fetcher: typeof fetch = vi.fn(async (_path, init) => {
    if (init?.method === "POST") value++;
    return Response.json({ value });
  });
  vi.stubGlobal("fetch", fetcher);

  await expect(Promise.all([api<Result>("/api/sample"), api<Result>("/api/sample")])).resolves.toEqual([
    { value: 1 },
    { value: 1 },
  ]);
  expect(fetcher).toHaveBeenCalledTimes(1);

  await api<Result>("/api/sample", { json: {} });
  await expect(api<Result>("/api/sample")).resolves.toEqual({ value: 2 });
  expect(fetcher).toHaveBeenCalledTimes(3);
});
