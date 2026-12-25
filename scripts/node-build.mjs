import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { buildClient } from "./npm.mjs";

const rootDir = resolve(import.meta.dirname, "..");
const clientDir = resolve(rootDir, "client");
const serverDir = resolve(rootDir, "server");
const outDir = resolve(rootDir, "dist-node");

// Bundles the app for any Node.js host (Solare, an Oracle VM, ...) into dist-node/: copy that folder to the host,
// run `npm ci --omit=dev` there, then `node index.js`. Migrations are applied when it starts.

// 1. Build client WITHOUT CF_BUILD=1 so the full Watermark tab (General + Custom) is included.
buildClient();

// 2. Prepare dist-node/.
rmSync(outDir, { recursive: true, force: true });
mkdirSync(outDir, { recursive: true });

// The bundle says which commit it is (GET /api/health), so a deploy can check that the new one is live.
const commit = process.env.BUILD_COMMIT ?? "";

// 3. Bundle server/src/node/node.ts and watermark plugin (externalize npm deps for the host's npm install).
const esbuildModule = await import(pathToFileURL(resolve(serverDir, "node_modules/esbuild/lib/main.js")).href);
await esbuildModule.build({
  entryPoints: [resolve(serverDir, "src/node/node.ts")],
  bundle: true,
  platform: "node",
  format: "esm",
  target: "node22",
  packages: "external",
  tsconfig: resolve(serverDir, "tsconfig.json"),
  outfile: resolve(outDir, "index.js"),
  banner: commit ? { js: `process.env.BUILD_COMMIT = ${JSON.stringify(commit)};` } : {},
  logLevel: "info",
});

await esbuildModule.build({
  entryPoints: [resolve(serverDir, "src/modules/watermark/infra/local.ts")],
  bundle: true,
  platform: "node",
  format: "esm",
  target: "node22",
  packages: "external",
  tsconfig: resolve(serverDir, "tsconfig.json"),
  outfile: resolve(outDir, "watermark-local.js"),
  logLevel: "info",
});

// 4. Copy runtime assets: client/dist, migrations, watermark scripts, package.json (Node >=24), package-lock.json.
cpSync(resolve(clientDir, "dist"), resolve(outDir, "client/dist"), { recursive: true });
cpSync(resolve(serverDir, "migrations"), resolve(outDir, "migrations"), { recursive: true });

const watermarkScriptsSrc = resolve(serverDir, "src/modules/watermark/scripts");
if (existsSync(watermarkScriptsSrc)) {
  cpSync(watermarkScriptsSrc, resolve(outDir, "server/src/modules/watermark/scripts"), { recursive: true });
}

cpSync(resolve(serverDir, "package-lock.json"), resolve(outDir, "package-lock.json"));

const pkg = JSON.parse(readFileSync(resolve(serverDir, "package.json"), "utf8"));
pkg.engines = { node: ">=22" };
pkg.scripts = { start: "node index.js" };
delete pkg.devDependencies;
writeFileSync(resolve(outDir, "package.json"), `${JSON.stringify(pkg, null, 2)}\n`);

console.log(`Built the Node.js bundle (with watermark module) at ${outDir}`);
