import { resolve } from "node:path";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: {
      "@": resolve(import.meta.dirname, "src"),
      "@watermark-tab": resolve(import.meta.dirname, "src/features/watermark/components/watermark-tab.tsx"),
    },
  },
  test: {
    root: import.meta.dirname,
    include: ["test/**/*.test.ts"],
  },
});
