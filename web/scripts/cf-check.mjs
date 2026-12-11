import { spawnSync } from "node:child_process";

// Cross-platform pre-deploy check matching .github/workflows/ci-cd.yml:
// 1. TypeScript check (excluding local-only watermark feature)
// 2. Unit/integration tests (no network, watermark excluded)
// 3. Cloudflare client build + wrangler dry-run bundle + Miniflare (workerd) Worker tests
const env = { ...process.env, FEATURE_WATERMARK_REMOVAL: "false", WRANGLER_SEND_METRICS: "false" };
const isWin = process.platform === "win32";

for (const args of [["run", "typecheck:ci"], ["test"], ["run", "test:worker"]]) {
  const res = isWin
    ? spawnSync("cmd.exe", ["/c", "npm.cmd", ...args], { stdio: "inherit", env })
    : spawnSync("npm", args, { stdio: "inherit", env });
  if (res.status !== 0) process.exit(res.status ?? 1);
}
