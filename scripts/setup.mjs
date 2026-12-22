import { copyFileSync, existsSync } from "node:fs";
import { resolve } from "node:path";
import { clientDir, npm, root, serverDir } from "./npm.mjs";

// One-time setup after cloning (safe to rerun): dependencies, the pre-commit hook and a .env to fill in.
npm(clientDir, ["install"]);
npm(serverDir, ["install"]);
npm(root, ["run", "--silent", "hooks"]);
if (!existsSync(resolve(root, ".env"))) {
  copyFileSync(resolve(root, ".env.example"), resolve(root, ".env"));
  console.log("Created .env from .env.example. Set APP_SECRET in it before the first start.");
}
