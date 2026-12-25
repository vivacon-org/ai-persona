import { resolve } from "node:path";
import { buildSync } from "esbuild";
import { bundleExtension } from "./extension-bundle.mjs";

// The folder to choose in chrome://extensions → Load unpacked. The app offers the same as a download (scripts/extension.mjs).
const target = resolve(import.meta.dirname, "dist/extension");
bundleExtension(buildSync, target);
console.log(`Extension built: ${target}`);
