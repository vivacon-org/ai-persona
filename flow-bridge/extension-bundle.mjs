import { cpSync, mkdirSync, rmSync } from "node:fs";
import { resolve } from "node:path";

const source = resolve(import.meta.dirname, "src/extension");

/** Bundles the extension into a folder that Chrome can load. Takes esbuild's buildSync, so the app's build can use its own. */
export function bundleExtension(buildSync, target) {
  rmSync(target, { recursive: true, force: true });
  mkdirSync(target, { recursive: true });
  buildSync({
    entryPoints: ["background", "content", "popup"].map((name) => resolve(source, `${name}.ts`)),
    outdir: target,
    bundle: true,
    format: "iife",
    target: "chrome130",
  });
  for (const name of ["manifest.json", "popup.html", "popup.css"]) cpSync(resolve(source, name), resolve(target, name));
}
