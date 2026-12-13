import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const WEB = join(import.meta.dirname, "../..");

describe("cross-platform build and deploy scripts", () => {
  const pkg = JSON.parse(readFileSync(join(WEB, "package.json"), "utf8")) as {
    scripts: Record<string, string>;
  };

  // Scripts intended to work on Windows, Linux, and macOS
  const crossPlatformScripts = Object.entries(pkg.scripts).filter(([name]) => name !== "install-server");

  it("package.json build, test, and cf scripts avoid POSIX-only shell syntax", () => {
    for (const [name, cmd] of crossPlatformScripts) {
      expect(cmd, `script "${name}" should not use POSIX ./`).not.toMatch(/(^|\s)\.\//);
      expect(cmd, `script "${name}" should not use POSIX inline VAR=val`).not.toMatch(/^[A-Z0-9_]+=/);
      expect(cmd, `script "${name}" should not use POSIX rm -rf`).not.toMatch(/\brm\s+-rf\b/);
    }
  });

  it("Cloudflare build and check scripts use cross-platform Node entrypoints", () => {
    expect(pkg.scripts["build:cf"]).toBe("node scripts/cf-build.mjs");
    expect(pkg.scripts["cf:check"]).toBe("node scripts/cf-check.mjs");
    expect(existsSync(join(WEB, "scripts", "cf-build.mjs"))).toBe(true);
    expect(existsSync(join(WEB, "scripts", "cf-check.mjs"))).toBe(true);
  });

  it("wrangler.jsonc configures the Worker and disables the General watermark tab", () => {
    const raw = readFileSync(join(WEB, "server/wrangler.jsonc"), "utf8");
    expect(raw).toContain('"main": "src/worker/index.ts"');
    expect(raw).toContain('"directory": "../dist"');
    expect(raw).toContain('"FEATURE_WATERMARK_GENERAL_TAB": "false"');
    expect(existsSync(join(WEB, "server", "src", "worker", "index.ts"))).toBe(true);
  });
});
