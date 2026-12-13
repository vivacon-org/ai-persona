import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, relative, resolve } from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = resolve(import.meta.dirname, "../../..");

function walkTs(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    if (name === "node_modules" || name === "dist" || name === ".wrangler") continue;
    const full = resolve(dir, name);
    if (statSync(full).isDirectory()) walkTs(full, out);
    else if (/\.(ts|tsx)$/.test(name)) out.push(full);
  }
  return out;
}

function toPosix(p: string): string {
  return p.replace(/\\/g, "/");
}

function importsIn(filePath: string, opts: { includeTypeOnly?: boolean } = {}): string[] {
  const src = readFileSync(filePath, "utf8");
  const specs: string[] = [];
  for (const m of src.matchAll(/(?:from|import)\s+["']([^"']+)["']/g)) {
    const lineStart = src.lastIndexOf("\n", m.index ?? 0) + 1;
    const stmt = src.slice(lineStart, m.index ?? 0);
    if (!opts.includeTypeOnly && /^\s*import\s+type\b/.test(stmt)) continue;
    if (m[1]) specs.push(m[1]);
  }
  for (const m of src.matchAll(/import\s*\(\s*["']([^"']+)["']\s*\)/g)) {
    if (m[1]) specs.push(m[1]);
  }
  return specs
    .filter((spec) => spec.startsWith(".") || spec.startsWith("@/"))
    .map((spec) => {
      if (spec.startsWith("@/")) return `client/src/${spec.slice(2)}`.replace(/\.(ts|tsx)$/, "");
      return toPosix(relative(ROOT, resolve(dirname(filePath), spec))).replace(/\.(ts|tsx)$/, "");
    });
}

const DEPLOYED_MODULES = ["trends", "studio", "publishing", "settings"] as const;
const ALL_DOMAIN_MODULES = [...DEPLOYED_MODULES, "watermark"] as const;
const FE_FEATURES = ["today", "trends", "studio", "publishing", "settings", "watermark"] as const;

describe("modular monolith architecture boundaries", () => {
  it("never imports server/src/modules/watermark/ from worker, deployed modules, shared, build, or app", () => {
    const guarded = [
      ...walkTs(resolve(ROOT, "server/src/worker")),
      ...DEPLOYED_MODULES.flatMap((m) => walkTs(resolve(ROOT, "server/src/modules", m))),
      ...walkTs(resolve(ROOT, "server/src/modules/shared")),
      resolve(ROOT, "server/src/app/build.ts"),
      resolve(ROOT, "server/src/app/app.ts"),
    ];
    for (const file of guarded) {
      const bad = importsIn(file, { includeTypeOnly: true }).filter(
        (target) => target === "server/src/modules/watermark" || target.startsWith("server/src/modules/watermark/"),
      );
      expect(bad, `${toPosix(relative(ROOT, file))} must not import server/src/modules/watermark/`).toEqual([]);
    }
  });

  it("enforces cross-module encapsulation (only public server/src/modules/<other>/index.ts)", () => {
    for (const mod of DEPLOYED_MODULES) {
      for (const file of walkTs(resolve(ROOT, "server/src/modules", mod))) {
        const bad = importsIn(file, { includeTypeOnly: true }).filter((target) => {
          const m = /^server\/src\/modules\/([^/]+)(?:\/(.*))?$/.exec(target);
          if (!m || m[1] === mod || m[1] === "shared") return false;
          return m[2] !== undefined && m[2] !== "index";
        });
        expect(bad, `${toPosix(relative(ROOT, file))} must only import another module via its index.ts`).toEqual([]);
      }
    }
  });

  it("enforces Clean Architecture dependency direction inside every module (no domain -> infra)", () => {
    for (const mod of ALL_DOMAIN_MODULES) {
      const domainDir = resolve(ROOT, "server/src/modules", mod, "domain");
      for (const file of walkTs(domainDir)) {
        const bad = importsIn(file, { includeTypeOnly: true }).filter(
          (target) =>
            target.includes("/infra/") ||
            target === `server/src/modules/${mod}/routes` ||
            target === `server/src/modules/${mod}/auth-routes` ||
            target.startsWith("client/") ||
            (target.startsWith("server/src/") && !target.startsWith("server/src/modules/")),
        );
        expect(bad, `${toPosix(relative(ROOT, file))} (domain) must not depend on infra or outer layers`).toEqual([]);
      }

      const routesFile = resolve(ROOT, "server/src/modules", mod, "routes.ts");
      const bad = importsIn(routesFile, { includeTypeOnly: true }).filter((target) =>
        target.startsWith(`server/src/modules/${mod}/infra/`),
      );
      expect(bad, `${toPosix(relative(ROOT, routesFile))} must not import module infra/ directly`).toEqual([]);
    }
  });

  it("keeps server/src/modules/shared/ and server/src/modules/shared/domain/ pure", () => {
    for (const file of walkTs(resolve(ROOT, "server/src/modules/shared/domain"))) {
      const bad = importsIn(file, { includeTypeOnly: true }).filter(
        (target) => !target.startsWith("server/src/modules/shared/domain/"),
      );
      expect(bad, `${toPosix(relative(ROOT, file))} must only import server/src/modules/shared/domain/`).toEqual([]);
    }
    for (const file of walkTs(resolve(ROOT, "server/src/modules/shared"))) {
      const bad = importsIn(file, { includeTypeOnly: true }).filter((target) => {
        if (target.startsWith("client/")) return true;
        if (target.startsWith("server/src/") && !target.startsWith("server/src/modules/")) return true;
        const m = /^server\/src\/modules\/([^/]+)\//.exec(target);
        return Boolean(m && m[1] !== "shared");
      });
      expect(bad, `${toPosix(relative(ROOT, file))} must not depend on domain modules or runtimes`).toEqual([]);
    }
  });

  it("enforces feature-based frontend boundaries under client/src/ and zero server imports", () => {
    for (const file of walkTs(resolve(ROOT, "client/src/shared"))) {
      const bad = importsIn(file, { includeTypeOnly: true }).filter(
        (target) => target.startsWith("client/src/features/") || target.startsWith("client/src/app/"),
      );
      expect(bad, `${toPosix(relative(ROOT, file))} (client/src/shared) must not import features or app`).toEqual([]);
    }

    for (const feat of FE_FEATURES) {
      for (const file of walkTs(resolve(ROOT, "client/src/features", feat))) {
        const bad = importsIn(file, { includeTypeOnly: true }).filter((target) => {
          if (target.startsWith("client/src/app/")) return true;
          const m = /^client\/src\/features\/([^/]+)(?:\/(.*))?$/.exec(target);
          if (!m || m[1] === feat) return false;
          return m[2] !== undefined && m[2] !== "index";
        });
        expect(bad, `${toPosix(relative(ROOT, file))} must not import app/ or another feature's internals`).toEqual([]);
      }
    }

    for (const file of walkTs(resolve(ROOT, "client"))) {
      const rel = toPosix(relative(ROOT, file));
      if (!rel.startsWith("client/src/features/watermark/") && !rel.startsWith("client/test/")) {
        const bad = importsIn(file, { includeTypeOnly: true }).filter((target) =>
          target.startsWith("client/src/features/watermark/"),
        );
        expect(bad, `${rel} must not import client/src/features/watermark/ directly (use @watermark-tab)`).toEqual([]);
      }
      const anyServerImports = importsIn(file, { includeTypeOnly: true }).filter((target) =>
        target.startsWith("server/"),
      );
      expect(anyServerImports, `${rel} must not import anything from server/`).toEqual([]);
    }
  });

  it("forbids any TypeScript 'any' or 'unknown' in core server/src/modules/ and server/src/", () => {
    const stripCommentsAndStrings = (s: string) =>
      s.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, "").replace(/(["'`])(?:\\.|(?!\1)[^\\])*\1/g, '""');
    for (const dir of ["server/src/modules/shared", ...DEPLOYED_MODULES.map((m) => `server/src/modules/${m}`), "server/src"]) {
      for (const file of walkTs(resolve(ROOT, dir))) {
        if (toPosix(relative(ROOT, file)).startsWith("server/src/modules/watermark/")) continue;
        const clean = stripCommentsAndStrings(readFileSync(file, "utf8"));
        const anyHits = clean.match(/:\s*any\b|\bas\s+any\b|<[^>]*\bany\b[^>]*>|\bany\[\]/g) ?? [];
        expect(anyHits, `${toPosix(relative(ROOT, file))} must not use 'any'`).toEqual([]);
        if (toPosix(relative(ROOT, file)) !== "server/src/cli/account.ts") {
          const unknownHits = clean.match(/\bunknown\b/g) ?? [];
          expect(unknownHits, `${toPosix(relative(ROOT, file))} must not use 'unknown'`).toEqual([]);
        }
      }
    }
  });

  it("enforces one type (class, interface, or enum) per file across all of server/src/", () => {
    for (const file of walkTs(resolve(ROOT, "server/src"))) {
      if (file.endsWith("index.ts") || file.endsWith("types.ts")) continue;
      const src = readFileSync(file, "utf8");
      const types = src.match(/^\s*(?:export\s+)?(?:abstract\s+)?(?:class|interface|enum)\s+\w+/gm) ?? [];
      expect(types.length, `${toPosix(relative(ROOT, file))} must declare at most one class/interface/enum`).toBeLessThanOrEqual(1);
    }
  });

  it("enforces Repo/Service naming suffixes on injected domain constructor dependencies", () => {
    for (const mod of ["trends", "studio", "publishing"] as const) {
      for (const file of walkTs(resolve(ROOT, "server/src/modules", mod, "domain"))) {
        const src = readFileSync(file, "utf8");
        for (const m of src.matchAll(/\b(?:private|public|readonly)\s+(\w+)\s*:\s*([A-Z]\w*Repo)\b/g)) {
          expect(m[1]!.endsWith("Repo"), `${toPosix(relative(ROOT, file))}: param '${m[1]}: ${m[2]}' must end with 'Repo'`).toBe(true);
        }
        for (const m of src.matchAll(/\b(?:private|public|readonly)\s+(\w+)\s*:\s*([A-Z]\w*Service)\b/g)) {
          expect(m[1]!.endsWith("Service"), `${toPosix(relative(ROOT, file))}: param '${m[1]}: ${m[2]}' must end with 'Service'`).toBe(true);
        }
      }
    }
  });

  it("forbids 'any' in client/src/ and server/src/modules/watermark/", () => {
    const stripCommentsAndStrings = (s: string) =>
      s.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, "").replace(/(["'`])(?:\\.|(?!\1)[^\\])*\1/g, '""');
    for (const dir of ["client/src", "server/src/modules/watermark"]) {
      for (const file of walkTs(resolve(ROOT, dir))) {
        const clean = stripCommentsAndStrings(readFileSync(file, "utf8"));
        const anyHits = clean.match(/:\s*any\b|\bas\s+any\b|<[^>]*\bany\b[^>]*>|\bany\[\]/g) ?? [];
        expect(anyHits, `${toPosix(relative(ROOT, file))} must not use 'any'`).toEqual([]);
      }
    }
  });

  it("forbids node:* imports in domain/ and client/src/, and forbids server/ -> client/ imports", () => {
    const nodeRe = /(?:from|import)\s+["']node:[^"']+["']/g;
    for (const mod of [...ALL_DOMAIN_MODULES, "shared"]) {
      for (const file of walkTs(resolve(ROOT, "server/src/modules", mod, "domain"))) {
        const hits = readFileSync(file, "utf8").match(nodeRe) ?? [];
        expect(hits, `${toPosix(relative(ROOT, file))} (domain) must not import node:*`).toEqual([]);
      }
    }
    for (const file of walkTs(resolve(ROOT, "client/src"))) {
      const hits = readFileSync(file, "utf8").match(nodeRe) ?? [];
      expect(hits, `${toPosix(relative(ROOT, file))} (client) must not import node:*`).toEqual([]);
    }
    for (const file of walkTs(resolve(ROOT, "server"))) {
      const bad = importsIn(file, { includeTypeOnly: true }).filter((target) => target.startsWith("client/"));
      expect(bad, `${toPosix(relative(ROOT, file))} must not import anything from client/`).toEqual([]);
    }
  });

  it("forbids console.* in domain/, routes.ts, and app/app.ts (use Log port)", () => {
    const stripCommentsAndStrings = (s: string) =>
      s.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, "").replace(/(["'`])(?:\\.|(?!\1)[^\\])*\1/g, '""');
    const guarded = [
      ...ALL_DOMAIN_MODULES.flatMap((m) => [
        ...walkTs(resolve(ROOT, "server/src/modules", m, "domain")),
        resolve(ROOT, "server/src/modules", m, "routes.ts"),
      ]),
      ...walkTs(resolve(ROOT, "server/src/modules/shared/domain")),
      resolve(ROOT, "server/src/app/app.ts"),
    ];
    for (const file of guarded) {
      const clean = stripCommentsAndStrings(readFileSync(file, "utf8"));
      const hits = clean.match(/\bconsole\.(log|warn|error|info|debug)\b/g) ?? [];
      expect(hits, `${toPosix(relative(ROOT, file))} must use Log port instead of console.*`).toEqual([]);
    }
  });

  it("enforces an acyclic dependency graph across server/src/modules/*", () => {
    const mods = [...ALL_DOMAIN_MODULES, "shared"] as const;
    const edges = new Map<string, Set<string>>();
    for (const mod of mods) {
      const deps = new Set<string>();
      for (const file of walkTs(resolve(ROOT, "server/src/modules", mod))) {
        for (const target of importsIn(file, { includeTypeOnly: true })) {
          const m = /^server\/src\/modules\/([^/]+)\//.exec(target);
          if (m && m[1] && m[1] !== mod) deps.add(m[1]);
        }
      }
      edges.set(mod, deps);
    }

    const visiting = new Set<string>();
    const visited = new Set<string>();
    const visit = (node: string, stack: string[]) => {
      if (visited.has(node)) return;
      if (visiting.has(node)) {
        throw new Error(`Circular module dependency: ${[...stack, node].join(" -> ")}`);
      }
      visiting.add(node);
      for (const dep of edges.get(node) ?? []) visit(dep, [...stack, node]);
      visiting.delete(node);
      visited.add(node);
    };
    for (const mod of mods) visit(mod, []);
  });

  it("keeps pure infra DTO/model files inside model/ subfolders", () => {
    const stripCommentsAndStrings = (s: string) =>
      s.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, "").replace(/(["'`])(?:\\.|(?!\1)[^\\])*\1/g, '""');
    for (const mod of [...ALL_DOMAIN_MODULES, "shared"]) {
      const infraDir = resolve(ROOT, "server/src/modules", mod, "infra");
      for (const file of walkTs(infraDir)) {
        const rel = toPosix(relative(ROOT, file));
        if (rel.includes("/model/")) continue;
        const clean = stripCommentsAndStrings(readFileSync(file, "utf8"));
        const hasRuntimeCode = /\b(?:class|function|enum)\b|\b(?:export\s+)?(?:const|let)\b/.test(clean);
        expect(hasRuntimeCode, `${rel} is a pure model/interface file in infra/ and should live in a model/ subfolder`).toBe(true);
      }
    }
  });

  it("enforces strictest TypeScript compiler flags in both client/ and server/", () => {
    const requiredFlags = [
      "strict",
      "strictNullChecks",
      "strictPropertyInitialization",
      "noImplicitAny",
      "strictFunctionTypes",
      "strictBindCallApply",
      "useUnknownInCatchVariables",
      "alwaysStrict",
      "noImplicitThis",
      "exactOptionalPropertyTypes",
      "noUncheckedIndexedAccess",
      "verbatimModuleSyntax",
      "noImplicitReturns",
      "noUnusedLocals",
      "noUnusedParameters",
      "noImplicitOverride",
      "forceConsistentCasingInFileNames",
    ] as const;
    for (const cfgPath of ["client/tsconfig.json", "server/tsconfig.json"]) {
      const parsed = JSON.parse(readFileSync(resolve(ROOT, cfgPath), "utf8")) as {
        compilerOptions: Record<string, unknown>;
      };
      for (const flag of requiredFlags) {
        expect(parsed.compilerOptions[flag], `${cfgPath} must keep compilerOptions.${flag} = true`).toBe(true);
      }
    }
  });
});
