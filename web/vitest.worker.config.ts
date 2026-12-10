import { defineConfig } from "vitest/config";

// npm run test:worker: the built Worker (wrangler deploy --dry-run) in workerd, Cloudflare's runtime, with local D1, R2 and queues.
// No network: every outside request from the Worker is answered by the test (see outbound in test-worker/worker.test.ts).
export default defineConfig({ test: { root: ".", include: ["test-worker/**/*.test.ts"], testTimeout: 30_000, hookTimeout: 60_000 } });
