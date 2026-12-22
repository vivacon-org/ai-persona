import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { Hono } from "hono";
import { describe, expect, it } from "vitest";
import { csrfProtection } from "@/app/csrf-protection";
import { PAGE_HEADERS, securityHeaders } from "@/app/security-headers";

describe("security headers", () => {
  const app: Hono = new Hono();
  app.use("*", securityHeaders());
  app.get("/api/private", (ctx) => ctx.json({}));
  app.get("/media/a.jpg", (ctx) => ctx.body("x", 200, { "Cache-Control": "private, max-age=60" }));
  app.get("/", (ctx) => ctx.html("<p>page</p>"));

  it("are the same on Cloudflare's static files (client/public/_headers) as on Node", () => {
    const text: string = readFileSync(resolve(import.meta.dirname, "../../../client/public/_headers"), "utf8");
    const listed = text
      .split("\n")
      .filter((line) => line.startsWith("  "))
      .map((line) => [line.slice(0, line.indexOf(":")).trim(), line.slice(line.indexOf(":") + 1).trim()]);
    expect(Object.fromEntries(listed)).toEqual(PAGE_HEADERS);
  });

  it("let the page run its own scripts only, and nothing run in API answers and media", async () => {
    const page: Headers = (await app.request("/")).headers;
    expect(page.get("content-security-policy")).toContain("script-src 'self';");
    expect(page.get("content-security-policy")).not.toMatch(/unsafe|\*/);
    expect(page.get("x-frame-options")).toBe("DENY");
    for (const path of ["/api/private", "/media/a.jpg"])
      expect((await app.request(path)).headers.get("content-security-policy")).toContain("default-src 'none'");
    expect((await app.request("/api/private")).headers.get("cache-control")).toBe("no-store");
    expect((await app.request("/media/a.jpg")).headers.get("cache-control")).toBe("private, max-age=60");
  });
});

describe("CSRF protection", () => {
  const app: Hono = new Hono();
  app.use("/api/*", csrfProtection("https://app.example"));
  app.all("/api/*", (ctx) => ctx.text("ok"));
  const status = async (method: string, headers: Record<string, string>, path = "/api/x"): Promise<number> =>
    (await app.request(`http://inner.example${path}`, { method, headers })).status;

  it("refuses changes from other websites, for every content type and method", async () => {
    const json = { "content-type": "application/json" };
    for (const method of ["POST", "PUT", "PATCH", "DELETE"]) {
      expect(await status(method, { ...json, "sec-fetch-site": "cross-site" })).toBe(403);
      expect(await status(method, { ...json, "sec-fetch-site": "same-site" })).toBe(403);
      expect(await status(method, { ...json, origin: "https://evil.example" })).toBe(403);
      expect(await status(method, { ...json, origin: "null" })).toBe(403);
    }
  });

  it("lets the app itself, reads, scripts and signed webhooks through", async () => {
    expect(await status("POST", { "sec-fetch-site": "same-origin" })).toBe(200);
    expect(await status("POST", { origin: "https://inner.example" })).toBe(200);
    expect(await status("POST", { origin: "https://app.example" })).toBe(200); // behind a proxy
    expect(await status("POST", {})).toBe(200);
    expect(await status("GET", { "sec-fetch-site": "cross-site" })).toBe(200);
    expect(await status("POST", { origin: "https://evil.example" }, "/api/webhooks/meta")).toBe(200);
  });
});
