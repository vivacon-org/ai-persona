import { packExtension } from "./extension.mjs";
import { clientDir, ensureInstalled, node, serverDir, supervise } from "./npm.mjs";

// Local development: the API on http://localhost:8787 restarts when server code changes (tsx watch),
// and the page on http://localhost:5173 updates as you edit client code (Vite hot reload, no F5 needed).
// The local SQLite database is migrated when the server starts.
ensureInstalled();
packExtension();
console.log("Open http://localhost:5173 (Ctrl+C stops both).");
supervise([
  node(serverDir, "node_modules/tsx/dist/cli.mjs", ["watch", "--clear-screen=false", "src/node/node.ts"]),
  node(clientDir, "node_modules/vite/bin/vite.js", ["--config", "vite.config.ts"]),
]);
