import { cpSync, mkdirSync, rmSync } from "node:fs";
import { resolve } from "node:path";
import { build } from "esbuild";

// Bundles the extension into dist/extension: the folder to choose in chrome://extensions → Load unpacked.
const source = resolve(import.meta.dirname, "src/extension");
const target = resolve(import.meta.dirname, "dist/extension");
rmSync(target, { recursive: true, force: true });
mkdirSync(target, { recursive: true });
await build({
  entryPoints: ["background", "content", "popup"].map((name) => resolve(source, `${name}.ts`)),
  outdir: target,
  bundle: true,
  format: "iife",
  target: "chrome130",
});
for (const name of ["manifest.json", "popup.html", "popup.css"]) cpSync(resolve(source, name), resolve(target, name));
console.log(`Extension built: ${target}`);
