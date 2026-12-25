import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { buildClient, ensureInstalled, node, npm, root, serverDir, supervise } from "./npm.mjs";

// Google Flow as a provider on this computer: builds the extension, makes the two keys the first time, then runs the
// bridge and the app together (as `npm start` does). Setup in Chrome: flow-bridge/README.md.
const flowDir = resolve(root, "flow-bridge");
const port = process.env.FLOW_BRIDGE_PORT || "8790";

ensureInstalled();
if (!existsSync(resolve(flowDir, "node_modules"))) npm(flowDir, ["install"]);
npm(flowDir, ["run", "--silent", "build"]);
buildClient();
if (!existsSync(resolve(flowDir, "data/keys.json"))) {
  console.log("\nFirst start. Save these two keys now:");
  npm(flowDir, ["run", "--silent", "key", "--", "extension"]);
  npm(flowDir, ["run", "--silent", "key", "--", "add", "ai-persona"]);
  console.log("The first goes into the extension, the second into Settings → Connections → Google Flow.\n");
}
supervise([
  node(flowDir, "src/bridge/main.ts", []),
  node(serverDir, "node_modules/tsx/dist/cli.mjs", ["src/node/node.ts"], {
    MEDIA_BRIDGE_URL: `http://127.0.0.1:${port}`,
  }),
]);
