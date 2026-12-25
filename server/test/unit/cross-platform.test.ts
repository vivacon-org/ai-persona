import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { WORKER_PATHS } from "@/worker/worker-paths";

const WEB: string = join(import.meta.dirname, "../../..");

describe("cross-platform build and deploy scripts", () => {
  const clientPkg: { scripts: Record<string, string> } = JSON.parse(
    readFileSync(join(WEB, "client", "package.json"), "utf8"),
  ) as {
    scripts: Record<string, string>;
  };
  const serverPkg: { scripts: Record<string, string> } = JSON.parse(
    readFileSync(join(WEB, "server", "package.json"), "utf8"),
  ) as {
    scripts: Record<string, string>;
  };

  const crossPlatformScripts: (readonly [`client:${string}`, string] | readonly [`server:${string}`, string])[] = [
    ...Object.entries(clientPkg.scripts).map(([k, v]) => [`client:${k}`, v] as const),
    ...Object.entries(serverPkg.scripts).map(([k, v]) => [`server:${k}`, v] as const),
  ];

  it("client and server package.json scripts avoid POSIX-only shell syntax", () => {
    for (const [name, cmd] of crossPlatformScripts) {
      expect(cmd, `script "${name}" should not use POSIX ./`).not.toMatch(/(^|\s)\.\//);
      expect(cmd, `script "${name}" should not use POSIX inline VAR=val`).not.toMatch(/^[A-Z0-9_]+=/);
      expect(cmd, `script "${name}" should not use POSIX rm -rf`).not.toMatch(/\brm\s+-rf\b/);
    }
  });

  it("Cloudflare build and check scripts use cross-platform Node entrypoints", () => {
    expect(serverPkg.scripts["cf:deploy"]).toContain("node ../scripts/cf-build.mjs");
    expect(existsSync(join(WEB, "scripts", "cf-build.mjs"))).toBe(true);
    expect(existsSync(join(WEB, "scripts", "cf-check.mjs"))).toBe(true);
  });

  it("wrangler.jsonc configures the Worker and disables the General watermark tab", () => {
    const raw: string = readFileSync(join(WEB, "server/wrangler.jsonc"), "utf8");
    expect(raw).toContain('"main": "src/worker/index.ts"');
    expect(raw).toContain('"directory": "../client/dist"');
    expect(raw).toContain('"FEATURE_WATERMARK_GENERAL_TAB": "false"');
    expect(existsSync(join(WEB, "server", "src", "worker", "index.ts"))).toBe(true);
    // Any other path is answered with a client file, before the Worker sees it.
    expect(raw).toContain(`"run_worker_first": [${WORKER_PATHS.map((path) => `"${path}*"`).join(", ")}]`);
  });
});
