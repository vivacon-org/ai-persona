import { resolve } from "node:path";
import { KeyStore } from "./key-store.ts";

const USAGE = `Usage:
  npm run key -- extension         a connection code for the Chrome extension
  npm run key -- add <app name>    a key for an app that calls the API
  npm run key -- remove <name>     takes a key away
  npm run key -- list`;

const port = process.env.FLOW_BRIDGE_PORT || "8790";
const store = new KeyStore(resolve(import.meta.dirname, "../../data/keys.json"));
const [command = "", ...rest] = process.argv.slice(2);
const name = rest.join(" ").trim();

if (command === "extension") {
  const key = store.add("extension", "extension");
  console.log(`Connection code for the extension (shown once):\nhttp://127.0.0.1:${port}/v1#${key}`);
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
