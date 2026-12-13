import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, relative, resolve } from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = resolve(import.meta.dirname, "..");

function walkTs(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const full = resolve(dir, name);
    if (statSync(full).isDirectory()) walkTs(full, out);
    else if (/\.(ts|tsx)$/.test(name)) out.push(full);
  }
  return out;
}

function toPosix(p: string): string {
  return p.replace(/\\/g, "/");
}

function importsIn(filePath: string): string[] {
  const src = readFileSync(filePath, "utf8");
  const specs: string[] = [];
  for (const m of src.matchAll(/(?:from|import)\s+["'](\.[^"']+)["']/g)) {
    specs.push(m[1]);
  }
  for (const m of src.matchAll(/import\s*\(\s*["'](\.[^"']+)["']\s*\)/g)) {
    specs.push(m[1]);
  }
  return specs.map((spec) => toPosix(relative(ROOT, resolve(dirname(filePath), spec))).replace(/\.(ts|tsx)$/, ""));
}

const DEPLOYED_MODULES = ["trends", "studio", "publishing", "settings"] as const;

describe("modular monolith architecture boundaries", () => {
  it("never imports modules/watermark/ from worker, deployed modules, shared, server/build, or server/app", () => {
    const guarded = [
      ...walkTs(resolve(ROOT, "server/worker")),
      ...DEPLOYED_MODULES.flatMap((m) => walkTs(resolve(ROOT, "modules", m))),
      ...walkTs(resolve(ROOT, "modules/shared")),
      resolve(ROOT, "server/build.ts"),
      resolve(ROOT, "server/app.ts"),
    ];
    for (const file of guarded) {
      const bad = importsIn(file).filter(
        (target) => target === "modules/watermark" || target.startsWith("modules/watermark/"),
      );
      expect(bad, `${toPosix(relative(ROOT, file))} must not import modules/watermark/`).toEqual([]);
    }
  });

  it("enforces cross-module encapsulation (only public modules/<other>/index.ts)", () => {
    for (const mod of DEPLOYED_MODULES) {
      for (const file of walkTs(resolve(ROOT, "modules", mod))) {
        const bad = importsIn(file).filter((target) => {
          const m = /^modules\/([^/]+)(?:\/(.*))?$/.exec(target);
          if (!m || m[1] === mod || m[1] === "shared") return false;
          return m[2] !== undefined && m[2] !== "index" && m[2] !== "client/index" && m[2] !== "client";
        });
        expect(bad, `${toPosix(relative(ROOT, file))} must only import another module via its index.ts`).toEqual([]);
      }
    }
  });

  it("enforces Clean Architecture dependency direction inside each module", () => {
    for (const mod of DEPLOYED_MODULES) {
      const domainDir = resolve(ROOT, "modules", mod, "domain");
      for (const file of walkTs(domainDir)) {
        const bad = importsIn(file).filter(
          (target) =>
            target.startsWith(`modules/${mod}/infra/`) ||
            target === `modules/${mod}/routes` ||
            target === `modules/${mod}/auth-routes` ||
            target.startsWith(`modules/${mod}/client/`) ||
            target.startsWith("server/"),
        );
        expect(bad, `${toPosix(relative(ROOT, file))} (domain) must not depend on outer layers`).toEqual([]);
      }

      const outerFiles = [
        ...walkTs(resolve(ROOT, "modules", mod, "client")),
        resolve(ROOT, "modules", mod, "routes.ts"),
      ];
      for (const file of outerFiles) {
        const bad = importsIn(file).filter((target) => target.startsWith(`modules/${mod}/infra/`));
        expect(bad, `${toPosix(relative(ROOT, file))} must not import module infra/ directly`).toEqual([]);
      }
    }
  });

  it("keeps modules/shared/ pure (no imports from domain modules, watermark, server, or client)", () => {
    for (const file of walkTs(resolve(ROOT, "modules/shared"))) {
      const bad = importsIn(file).filter((target) => {
        if (/^(server|client)\//.test(target)) return true;
        const m = /^modules\/([^/]+)\//.exec(target);
        return Boolean(m && m[1] !== "shared");
      });
      expect(bad, `${toPosix(relative(ROOT, file))} must not depend on domain modules or runtimes`).toEqual([]);
    }
  });
});
