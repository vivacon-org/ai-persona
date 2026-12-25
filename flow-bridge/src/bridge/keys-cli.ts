import { resolve } from "node:path";
import { KeyStore } from "./key-store.ts";

const USAGE = `Usage:
  npm run key -- extension         a key for the Chrome extension
  npm run key -- add <app name>    a key for an app that calls the API
  npm run key -- remove <name>     takes a key away
  npm run key -- list`;

const store = new KeyStore(resolve(import.meta.dirname, "../../data/keys.json"));
const [command = "", ...rest] = process.argv.slice(2);
const name = rest.join(" ").trim();

if (command === "extension") {
  console.log(`Key for the extension (shown once):\n${store.add("extension", "extension")}`);
} else if (command === "add" && name && name !== "extension") {
  console.log(`Key for ${name} (shown once):\n${store.add(name, "caller")}`);
} else if (command === "remove" && name) {
  console.log(store.remove(name) ? `Removed ${name}.` : `There is no key named ${name}.`);
} else if (command === "list") {
  for (const entry of store.list()) console.log(`${entry.name} (${entry.role})`);
} else {
  console.log(USAGE);
  process.exitCode = 1;
}
