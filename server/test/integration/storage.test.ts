import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Hono } from "hono";
import { beforeEach, expect, it, vi } from "vitest";
import { makeApp } from "@/app/app";
import { localRuntime } from "@/app/container";
import { buildPlatform, type Platform } from "@/app/platform";
import type { Runtime } from "@/app/runtime";
import { configFrom } from "@/modules/shared/infra/config/config";
import { MemoryMailer, MemoryStore, readJson, testConfig } from "../support/helpers";

type Storage = {
  usedBytes: number;
  personaBytes: number;
  limitBytes: number;
  files: { file: string; bytes: number; source: string; reference: boolean; post: string | null }[];
  next: string | null;
};

const LIMIT = 1000;
let runtime: Runtime;
let platform: Platform;
let store: MemoryStore;
let app: Hono;
let alice: (method: string, path: string, body?: unknown) => Promise<Response>;

async function login(email: string): Promise<typeof alice> {
  let cookie: string = "";
  const send: typeof alice = async (method, path, body) => {
    const bytes: boolean = body instanceof Uint8Array;
    const response: Response = await app.request(path, {
      method,
      headers: { "Content-Type": bytes ? "image/jpeg" : "application/json", cookie },
      ...(body === undefined ? {} : { body: bytes ? (body as Uint8Array<ArrayBuffer>) : JSON.stringify(body) }),
    });
    cookie = response.headers.get("set-cookie")?.split(";")[0] ?? cookie;
    return response;
  };
  await send("POST", "/api/auth/register", { email, password: "a password" });
  return send;
}

const upload = (size: number, path: string = "/api/results/upload"): Promise<Response> =>
  alice("POST", path, new Uint8Array(size));
const storage = async (query: string = ""): Promise<Storage> => readJson(await alice("GET", "/api/storage" + query));

beforeEach(async () => {
  const config = { ...testConfig(mkdtempSync(join(tmpdir(), "aip-storage-"))), storageLimitBytes: LIMIT };
  store = new MemoryStore();
  runtime = { ...(await localRuntime(config, ":memory:")), logSinks: [], media: store, mailer: new MemoryMailer() };
  platform = buildPlatform(config, runtime);
  app = makeApp(platform);
  alice = await login("alice@example.com");
});

it("refuses what would pass the limit, over all personas of the account and for nobody else", async () => {
  expect((await upload(600)).status).toBe(200);
  await alice("POST", "/api/personas", { name: "Anna" });
  const refused: Response = await upload(401, "/api/persona/media");
  expect([refused.status, await refused.json()]).toEqual([
    409,
    { error: "Your storage is full. Delete files you no longer need in Settings → Storage." },
  ]);
  expect((await upload(400, "/api/persona/media")).status).toBe(200);
  expect(store.files.size).toBe(2);
  expect(await storage()).toMatchObject({ usedBytes: 1000, personaBytes: 400, limitBytes: LIMIT, next: null });
  alice = await login("bob@example.com");
  expect((await upload(1000)).status).toBe(200);
});

it("lets uploads at the same time not pass the limit together", async () => {
  const statuses: number[] = await Promise.all(Array.from({ length: 5 }, async () => (await upload(400)).status));
  expect(statuses.filter((status) => status === 200)).toHaveLength(2);
  expect((await storage()).usedBytes).toBe(800);
});

it("does not count a file that could not be stored", async () => {
  vi.spyOn(store, "put").mockRejectedValueOnce(new Error("storage is down"));
  expect((await upload(900)).status).toBe(500);
  expect((await storage()).usedBytes).toBe(0);
});

it("lists the largest files first, page by page, with what uses them", async () => {
  for (let size: number = 1; size <= 30; size++) await upload(size);
  await upload(20, "/api/persona/media");
  const first: Storage = await storage();
  const second: Storage = await storage("?after=" + encodeURIComponent(first.next!));
  const sizes: number[] = [...first.files, ...second.files].map(({ bytes }) => bytes);
  expect([first.files.length, second.next]).toEqual([24, null]);
  expect(sizes).toEqual([...Array.from({ length: 30 }, (_, index) => index + 1), 20].sort((a, b) => b - a));
  expect(first.files.filter(({ source }) => source === "gallery")).toMatchObject([{ bytes: 20, reference: true }]);
  expect((await alice("GET", "/api/storage?after=nonsense")).status).toBe(400);
});

it("deletes chosen files everywhere, but not one an unpublished post needs, and not somebody else's", async () => {
  const waiting: { id: string; file: string } = await readJson(await upload(100));
  const published: { id: string; file: string } = await readJson(await upload(200));
  const gallery: { file: string } = await readJson(await upload(300, "/api/persona/media"));
  const post = async (id: string): Promise<{ id: string }> =>
    readJson(await alice("POST", "/api/publications", { resultIds: [id] }));
  await post(waiting.id);
  const { id } = await post(published.id);
  await runtime.database.run("UPDATE studio_publications SET status = 'published' WHERE id = ?", id);
  expect((await storage()).files.map((file) => file.post)).toEqual([null, "published", "waiting"]);

  const files: string[] = [waiting.file, published.file, gallery.file];
  const own: typeof alice = alice;
  alice = await login("bob@example.com");
  expect(await readJson(await alice("POST", "/api/storage/delete", { files }))).toEqual({ deleted: 0, kept: 0 });
  alice = own;
  expect(await readJson(await alice("POST", "/api/storage/delete", { files }))).toEqual({ deleted: 2, kept: 1 });

  expect((await storage()).files.map(({ file }) => file)).toEqual([waiting.file]);
  expect((await storage()).usedBytes).toBe(100);
  expect(store.files.size).toBe(1);
  expect(await readJson<{ media: unknown[] }>(await alice("GET", "/api/persona/library"))).toMatchObject({ media: [] });
  expect(await readJson<{ id: string }[]>(await alice("GET", "/api/results"))).toMatchObject([{ id: waiting.id }]);
  expect((await alice("POST", "/api/storage/delete", { files: [] })).status).toBe(400);
});

it("deletes stills of reference videos that no prompt picked up after a day", async () => {
  const { personaId }: { personaId: string } = await readJson(await alice("GET", "/api/auth/status"));
  const container = await platform.personaContainer(personaId);
  const hoursAgo = (hours: number): number => Date.now() - hours * 3_600_000;
  for (const [file, createdAt] of [
    ["frames/old/0/0.jpg", hoursAgo(25)],
    ["frames/new/0/0.jpg", hoursAgo(1)],
    ["results/old.jpg", hoursAgo(25)],
  ] as const) {
    await store.put(file.replace("/", `/${personaId}/`), new Uint8Array(1));
    await runtime.database.run(
      "INSERT INTO media_files (persona_id, file, bytes, created_at) VALUES (?, ?, 1, ?)",
      personaId,
      file,
      createdAt,
    );
  }
  await container.housekeeping();
  expect((await storage()).files.map(({ file }) => file).sort()).toEqual(["frames/new/0/0.jpg", "results/old.jpg"]);
  expect(store.files.size).toBe(2);
});

it("takes the limit from STORAGE_LIMIT_MB, and 250 MB when it is missing or not a number", () => {
  const megabytes = (value?: string): number =>
    configFrom(value === undefined ? {} : { STORAGE_LIMIT_MB: value }).storageLimitBytes / 1024 / 1024;
  expect([megabytes(), megabytes("500"), megabytes("0"), megabytes("lots")]).toEqual([250, 500, 250, 250]);
});
