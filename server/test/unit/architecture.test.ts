import type { JsonObject } from "@/modules/shared/domain/valueobject/json-value";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { basename, dirname, relative, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { PLUGINS } from "@/plugins/registry";

const ROOT: string = resolve(import.meta.dirname, "../../..");

function walkTs(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    if (name === "node_modules" || name === "dist" || name === ".wrangler") continue;
    const full: string = resolve(dir, name);
    if (statSync(full).isDirectory()) walkTs(full, out);
    else if (/\.(ts|tsx)$/.test(name)) out.push(full);
  }
  return out;
}

function toPosix(p: string): string {
  return p.replace(/\\/g, "/");
}

function importsIn(filePath: string, opts: { includeTypeOnly?: boolean } = {}): string[] {
  const src: string = readFileSync(filePath, "utf8");
  const specs: string[] = [];
  for (const m of src.matchAll(/(?:from|import)\s+["']([^"']+)["']/g)) {
    const lineStart: number = src.lastIndexOf("\n", m.index ?? 0) + 1;
    const stmt: string = src.slice(lineStart, m.index ?? 0);
    if (!opts.includeTypeOnly && /^\s*import\s+type\b/.test(stmt)) continue;
    if (m[1]) specs.push(m[1]);
  }
  for (const m of src.matchAll(/import\s*\(\s*["']([^"']+)["']\s*\)/g)) {
    if (m[1]) specs.push(m[1]);
  }
  return specs
    .filter((spec) => spec.startsWith(".") || spec.startsWith("@/"))
    .map((spec) => {
      if (spec.startsWith("@/")) {
        const prefix: string = toPosix(relative(ROOT, filePath)).startsWith("client/") ? "client/src/" : "server/src/";
        return `${prefix}${spec.slice(2)}`.replace(/\.(ts|tsx)$/, "");
      }
      return toPosix(relative(ROOT, resolve(dirname(filePath), spec))).replace(/\.(ts|tsx)$/, "");
    });
}

const DEPLOYED_MODULES: readonly [
  "accounts",
  "trends",
  "character",
  "studio",
  "publishing",
  "offers",
  "autopilot",
  "browser",
  "inbox",
  "settings",
  "storage",
] = [
  "accounts",
  "trends",
  "character",
  "studio",
  "publishing",
  "offers",
  "autopilot",
  "browser",
  "inbox",
  "settings",
  "storage",
] as const;
const ALL_DOMAIN_MODULES: readonly [
  "accounts",
  "trends",
  "character",
  "studio",
  "publishing",
  "offers",
  "autopilot",
  "browser",
  "inbox",
  "settings",
  "storage",
  "watermark",
] = [...DEPLOYED_MODULES, "watermark"] as const;

describe("modular monolith architecture boundaries", () => {
  it("never imports server/src/modules/watermark/ from worker, deployed modules, shared, build, or app", () => {
    const guarded: string[] = [
      ...walkTs(resolve(ROOT, "server/src/worker")),
      ...DEPLOYED_MODULES.flatMap((m) => walkTs(resolve(ROOT, "server/src/modules", m))),
      ...walkTs(resolve(ROOT, "server/src/modules/shared")),
      resolve(ROOT, "server/src/app/build.ts"),
      resolve(ROOT, "server/src/app/app.ts"),
    ];
    for (const file of guarded) {
      const bad: string[] = importsIn(file, { includeTypeOnly: true }).filter(
        (target) => target === "server/src/modules/watermark" || target.startsWith("server/src/modules/watermark/"),
      );
      expect(bad, `${toPosix(relative(ROOT, file))} must not import server/src/modules/watermark/`).toEqual([]);
    }
  });

  it("enforces cross-module encapsulation (only public server/src/modules/<other>/index.ts)", () => {
    for (const mod of DEPLOYED_MODULES) {
      for (const file of walkTs(resolve(ROOT, "server/src/modules", mod))) {
        const bad: string[] = importsIn(file, { includeTypeOnly: true }).filter((target) => {
          const m: RegExpExecArray | null = /^server\/src\/modules\/([^/]+)(?:\/(.*))?$/.exec(target);
          if (!m || m[1] === mod || m[1] === "shared") return false;
          return m[2] !== undefined && m[2] !== "index";
        });
        expect(bad, `${toPosix(relative(ROOT, file))} must only import another module via its index.ts`).toEqual([]);
      }
    }
  });

  it("enforces Clean Architecture dependency direction inside every module (no domain -> infra)", () => {
    for (const mod of ALL_DOMAIN_MODULES) {
      const domainDir: string = resolve(ROOT, "server/src/modules", mod, "domain");
      for (const file of walkTs(domainDir)) {
        const bad: string[] = importsIn(file, { includeTypeOnly: true }).filter(
          (target) =>
            target.includes("/infra/") ||
            target === `server/src/modules/${mod}/routes` ||
            target === `server/src/modules/${mod}/auth-routes` ||
            target.startsWith("client/") ||
            (target.startsWith("server/src/") && !target.startsWith("server/src/modules/")),
        );
        expect(bad, `${toPosix(relative(ROOT, file))} (domain) must not depend on infra or outer layers`).toEqual([]);
      }

      const routesFile: string = resolve(ROOT, "server/src/modules", mod, "routes.ts");
      const bad: string[] = importsIn(routesFile, { includeTypeOnly: true }).filter((target) =>
        target.startsWith(`server/src/modules/${mod}/infra/`),
      );
      expect(bad, `${toPosix(relative(ROOT, routesFile))} must not import module infra/ directly`).toEqual([]);
    }
  });

  it("keeps server/src/modules/shared/ and server/src/modules/shared/domain/ pure", () => {
    for (const file of walkTs(resolve(ROOT, "server/src/modules/shared/domain"))) {
      const bad: string[] = importsIn(file, { includeTypeOnly: true }).filter(
        (target) => !target.startsWith("server/src/modules/shared/domain/"),
      );
      expect(bad, `${toPosix(relative(ROOT, file))} must only import server/src/modules/shared/domain/`).toEqual([]);
    }
    for (const file of walkTs(resolve(ROOT, "server/src/modules/shared"))) {
      const bad: string[] = importsIn(file, { includeTypeOnly: true }).filter((target) => {
        if (target.startsWith("client/")) return true;
        if (target.startsWith("server/src/") && !target.startsWith("server/src/modules/")) return true;
        const m: RegExpExecArray | null = /^server\/src\/modules\/([^/]+)\//.exec(target);
        return Boolean(m && m[1] !== "shared");
      });
      expect(bad, `${toPosix(relative(ROOT, file))} must not depend on domain modules or runtimes`).toEqual([]);
    }
  });

  it("enforces one type (class, interface, or enum) per file across all of server/src/", () => {
    for (const file of walkTs(resolve(ROOT, "server/src"))) {
      if (file.endsWith("index.ts") || file.endsWith("types.ts")) continue;
      const src: string = readFileSync(file, "utf8");
      const types: [] | RegExpMatchArray =
        src.match(/^\s*(?:export\s+)?(?:abstract\s+)?(?:class|interface|enum)\s+\w+/gm) ?? [];
      expect(
        types.length,
        `${toPosix(relative(ROOT, file))} must declare at most one class/interface/enum`,
      ).toBeLessThanOrEqual(1);
    }
  });

  it("enforces Repo/Service naming suffixes on injected domain constructor dependencies", () => {
    for (const mod of [
      "trends",
      "character",
      "studio",
      "publishing",
      "offers",
      "inbox",
      "autopilot",
      "browser",
    ] as const) {
      for (const file of walkTs(resolve(ROOT, "server/src/modules", mod, "domain"))) {
        const src: string = readFileSync(file, "utf8");
        for (const m of src.matchAll(/\b(?:private|public|readonly)\s+(\w+)\s*:\s*([A-Z]\w*Repo)\b/g)) {
          expect(
            m[1]!.endsWith("Repo"),
            `${toPosix(relative(ROOT, file))}: param '${m[1]}: ${m[2]}' must end with 'Repo'`,
          ).toBe(true);
        }
        for (const m of src.matchAll(/\b(?:private|public|readonly)\s+(\w+)\s*:\s*([A-Z]\w*Service)\b/g)) {
          expect(
            m[1]!.endsWith("Service"),
            `${toPosix(relative(ROOT, file))}: param '${m[1]}: ${m[2]}' must end with 'Service'`,
          ).toBe(true);
        }
      }
    }
  });

  it("forbids node:* imports in domain/ and server/ -> client/ imports", () => {
    const nodeRe: RegExp = /(?:from|import)\s+["']node:[^"']+["']/g;
    for (const mod of [...ALL_DOMAIN_MODULES, "shared"]) {
      for (const file of walkTs(resolve(ROOT, "server/src/modules", mod, "domain"))) {
        const hits: [] | RegExpMatchArray = readFileSync(file, "utf8").match(nodeRe) ?? [];
        expect(hits, `${toPosix(relative(ROOT, file))} (domain) must not import node:*`).toEqual([]);
      }
    }
    for (const file of walkTs(resolve(ROOT, "server"))) {
      const bad: string[] = importsIn(file, { includeTypeOnly: true }).filter((target) => target.startsWith("client/"));
      expect(bad, `${toPosix(relative(ROOT, file))} must not import anything from client/`).toEqual([]);
    }
  });

  it("forbids console.* in domain/, routes.ts, and app/app.ts (use Log port)", () => {
    const stripCommentsAndStrings: (s: string) => string = (s: string) =>
      s.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, "").replace(/(["'`])(?:\\.|(?!\1)[^\\])*\1/g, '""');
    const guarded: string[] = [
      ...ALL_DOMAIN_MODULES.flatMap((m) => [
        ...walkTs(resolve(ROOT, "server/src/modules", m, "domain")),
        resolve(ROOT, "server/src/modules", m, "routes.ts"),
      ]),
      ...walkTs(resolve(ROOT, "server/src/modules/shared/domain")),
      resolve(ROOT, "server/src/app/app.ts"),
    ];
    for (const file of guarded) {
      const clean: string = stripCommentsAndStrings(readFileSync(file, "utf8"));
      const hits: [] | RegExpMatchArray = clean.match(/\bconsole\.(log|warn|error|info|debug)\b/g) ?? [];
      expect(hits, `${toPosix(relative(ROOT, file))} must use Log port instead of console.*`).toEqual([]);
    }
  });

  it("enforces an acyclic dependency graph across server/src/modules/*", () => {
    const mods: readonly string[] = [...ALL_DOMAIN_MODULES, "shared"] as const;
    const edges: Map<string, Set<string>> = new Map<string, Set<string>>();
    for (const mod of mods) {
      const deps: Set<string> = new Set<string>();
      for (const file of walkTs(resolve(ROOT, "server/src/modules", mod))) {
        for (const target of importsIn(file, { includeTypeOnly: true })) {
          const m: RegExpExecArray | null = /^server\/src\/modules\/([^/]+)(?:\/|$)/.exec(target);
          if (m && m[1] && m[1] !== mod) deps.add(m[1]);
        }
      }
      edges.set(mod, deps);
    }

    const visiting: Set<string> = new Set<string>();
    const visited: Set<string> = new Set<string>();
    const visit: (node: string, stack: string[]) => void = (node: string, stack: string[]) => {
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
    const stripCommentsAndStrings: (s: string) => string = (s: string) =>
      s.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, "").replace(/(["'`])(?:\\.|(?!\1)[^\\])*\1/g, '""');
    for (const mod of [...ALL_DOMAIN_MODULES, "shared"]) {
      const infraDir: string = resolve(ROOT, "server/src/modules", mod, "infra");
      for (const file of walkTs(infraDir)) {
        const rel: string = toPosix(relative(ROOT, file));
        if (rel.includes("/model/")) continue;
        const clean: string = stripCommentsAndStrings(readFileSync(file, "utf8"));
        const hasRuntimeCode: boolean = /\b(?:class|function|enum)\b|\b(?:export\s+)?(?:const|let)\b/.test(clean);
        expect(
          hasRuntimeCode,
          `${rel} is a pure model/interface file in infra/ and should live in a model/ subfolder`,
        ).toBe(true);
      }
    }
  });

  it("enforces strict TypeScript compiler flags for the server", () => {
    const requiredFlags: readonly [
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
    ] = [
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
    const config: { compilerOptions: JsonObject } = JSON.parse(
      readFileSync(resolve(ROOT, "server/tsconfig.json"), "utf8"),
    );
    for (const flag of requiredFlags) {
      expect(config.compilerOptions[flag], `tsconfig.json must keep compilerOptions.${flag} = true`).toBe(true);
    }
  });

  it("enforces kebab-case file names and PascalCase type/class/interface/enum names", () => {
    const kebabRe: RegExp = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
    const pascalRe: RegExp = /^[A-Z][A-Za-z0-9]*$/;
    for (const dir of ["server/src", "server/test", "client/src", "client/test"]) {
      for (const file of walkTs(resolve(ROOT, dir))) {
        const base: string = basename(file).split(".")[0] ?? "";
        expect(base, `${toPosix(relative(ROOT, file))} must use kebab-case file naming`).toMatch(kebabRe);
      }
    }
    for (const file of walkTs(resolve(ROOT, "server/src"))) {
      const src: string = readFileSync(file, "utf8");
      for (const m of src.matchAll(/^\s*(?:export\s+)?(?:abstract\s+)?(?:class|interface|enum|type)\s+(\w+)/gm)) {
        expect(m[1], `${toPosix(relative(ROOT, file))}: declaration '${m[1]}' must be PascalCase`).toMatch(pascalRe);
      }
    }
  });
  it("keeps plugins and the core apart (only app/ and the registry see plugin folders)", () => {
    // The core never depends on a plugin: plugins plug into it.
    for (const dir of ["server/src/modules", "server/src/worker", "server/src/node"]) {
      for (const file of walkTs(resolve(ROOT, dir))) {
        const bad: string[] = importsIn(file, { includeTypeOnly: true }).filter((target) =>
          target.startsWith("server/src/plugins/"),
        );
        expect(bad, `${toPosix(relative(ROOT, file))} must not import a plugin (wire it in app/)`).toEqual([]);
      }
    }
    // A plugin uses the plugin contract, the core's public pieces and its own folder; never app/ or another plugin.
    for (const file of walkTs(resolve(ROOT, "server/src/plugins"))) {
      const rel: string = toPosix(relative(ROOT, file));
      const own: string | undefined = /^server\/src\/plugins\/([^/]+)\//.exec(rel)?.[1];
      if (!own || own === "model") continue;
      const bad: string[] = importsIn(file, { includeTypeOnly: true }).filter((target) => {
        if (/^server\/src\/(app|worker|node|cli)\//.test(target)) return true;
        const plugin: string | undefined = /^server\/src\/plugins\/([^/]+)\//.exec(target)?.[1];
        return plugin !== undefined && plugin !== own && plugin !== "model";
      });
      expect(bad, `${rel} may only import the plugin contract, the core and its own folder`).toEqual([]);
    }
  });

  it("names no provider in the core (which networks and AIs exist is up to the plugins)", () => {
    const providers: string[] = PLUGINS.map((plugin) => plugin.manifest.id);
    const networks: string[] = ["instagram", "facebook"];
    const literal: RegExp = new RegExp(`["'\`](${[...providers, ...networks].join("|")})["'\`]`, "g");
    // The hashtag budget is one network's rule and its rows say so; Cloudflare is also a place the server runs on;
    // the operator's own Gemini gateway and model defaults are still typed in the config.
    const allowed: ReadonlySet<string> = new Set([
      "server/src/modules/trends/infra/persistence/hashtag-cache-impl.ts",
      "server/src/app/runtime.ts",
      "server/src/modules/shared/infra/config/config.ts",
    ]);
    for (const dir of ["server/src/modules", "server/src/app"]) {
      for (const file of walkTs(resolve(ROOT, dir))) {
        const rel: string = toPosix(relative(ROOT, file));
        if (allowed.has(rel) || rel.startsWith("server/src/modules/watermark/")) continue;
        const code: string = readFileSync(file, "utf8").replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, "");
        expect(
          [...code.matchAll(literal)].map((match) => match[1]),
          `${rel} must not name a provider`,
        ).toEqual([]);
      }
    }
  });
});
