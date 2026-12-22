import { buildClient, ensureInstalled, node, serverDir, supervise } from "./npm.mjs";

// Production-like local run: build client/dist once and serve it with the API on http://localhost:8787 (WEB_PORT).
// No auto reload: run it again after a change. The local SQLite database is migrated when the server starts.
ensureInstalled();
buildClient();
supervise([node(serverDir, "node_modules/tsx/dist/cli.mjs", ["src/node/node.ts"])]);
