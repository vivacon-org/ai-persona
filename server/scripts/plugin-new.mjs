// npm run plugin:new -- <id>: makes src/plugins/<id>/ from the template and registers it (src/plugins/registry.ts).
// Then fill in the manifest and the adapters, and run npm test (every registered plugin must pass the contract).
import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";

const id = process.argv[2] ?? "";
if (!/^[a-z][a-z0-9-]*$/.test(id)) {
  console.error("Usage: npm run plugin:new -- <id>   (lowercase letters, digits and dashes, e.g. openai or x-twitter)");
  process.exit(1);
}
const pluginsDir = new URL("../src/plugins/", import.meta.url);
const folder = new URL(`${id}/`, pluginsDir);
if (existsSync(folder)) {
  console.error(`src/plugins/${id}/ already exists.`);
  process.exit(1);
}
const camel = id.replace(/-([a-z0-9])/g, (_, c) => c.toUpperCase());
const constant = `${camel}Plugin`;
const keyPrefix = id.replace(/-/g, "_").toUpperCase();
const template = await readFile(new URL("template/template-plugin.ts", pluginsDir), "utf8");
const source = template
  .replaceAll("templatePlugin", constant)
  .replaceAll("TEMPLATE_API_KEY", `${keyPrefix}_API_KEY`)
  .replace('id: "template"', `id: "${id}"`)
  .replace(/\/\*\*\n \* A starting point[\s\S]*?\*\/\n/, `/** TODO: what ${id} does for the customer. */\n`);
await mkdir(folder);
await writeFile(new URL(`${id}-plugin.ts`, folder), source);

const registryUrl = new URL("registry.ts", pluginsDir);
const registry = await readFile(registryUrl, "utf8");
const withImport = registry.replace(
  'import type { Plugin } from "./plugin";',
  `import { ${constant} } from "./${id}/${id}-plugin";\nimport type { Plugin } from "./plugin";`,
);
const withEntry = withImport.replace(
  /(export const PLUGINS: readonly Plugin\[\] = \[)([^\]]*)\]/,
  (_, head, list) => `${head}${list.trim()}, ${constant}]`,
);
if (withEntry === withImport) {
  console.error("Could not add the plugin to src/plugins/registry.ts: add it to PLUGINS by hand.");
  process.exit(1);
}
await writeFile(registryUrl, withEntry);
console.log(`Made src/plugins/${id}/${id}-plugin.ts and added ${constant} to src/plugins/registry.ts.`);
console.log("Next: fill in the manifest and adapters, add the labels to client/src/shared/i18n (en-us.json, vi.json),");
console.log("then run: npm run format -- src/plugins && npm run lint && npm test");
