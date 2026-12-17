import { spawnSync } from "node:child_process";
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

const rootDir = resolve(import.meta.dirname, "..");
const clientDir = resolve(rootDir, "client");
const serverDir = resolve(rootDir, "server");
const outDir = resolve(rootDir, "dist-solare");

// 1. Build client (with CF_BUILD=1 so local-only watermark tab uses its stub).
const viteBin = resolve(clientDir, "node_modules/vite/bin/vite.js");
const clientBuild = spawnSync(process.execPath, [viteBin, "build", "--config", "vite.config.ts"], {
  cwd: clientDir,
  stdio: "inherit",
  env: { ...process.env, CF_BUILD: "1" },
});
if ((clientBuild.status ?? 1) !== 0) process.exit(clientBuild.status ?? 1);

// 2. Prepare dist-solare/.
rmSync(outDir, { recursive: true, force: true });
mkdirSync(outDir, { recursive: true });

// 3. Bundle server/src/node/node.ts into dist-solare/index.js (externalize npm deps for Solare's npm install).
const esbuildBin = resolve(serverDir, "node_modules/esbuild/bin/esbuild");
const serverBuild = spawnSync(
  process.execPath,
  [
    esbuildBin,
    "src/node/node.ts",
    "--bundle",
    "--platform=node",
    "--format=esm",
    "--target=node22",
    "--packages=external",
    `--outfile=${resolve(outDir, "index.js")}`,
  ],
  { cwd: serverDir, stdio: "inherit" },
);
if ((serverBuild.status ?? 1) !== 0) process.exit(serverBuild.status ?? 1);

// 4. Copy runtime assets: client/dist, migrations, package.json (Node >=22), package-lock.json.
cpSync(resolve(clientDir, "dist"), resolve(outDir, "client/dist"), { recursive: true });
cpSync(resolve(serverDir, "migrations"), resolve(outDir, "migrations"), { recursive: true });
cpSync(resolve(serverDir, "package-lock.json"), resolve(outDir, "package-lock.json"));

const pkg = JSON.parse(readFileSync(resolve(serverDir, "package.json"), "utf8"));
pkg.engines = { node: ">=22" };
pkg.scripts = { start: "node index.js" };
delete pkg.devDependencies;
writeFileSync(resolve(outDir, "package.json"), `${JSON.stringify(pkg, null, 2)}\n`);

console.log(`Built Solare bundle at ${outDir}`);
