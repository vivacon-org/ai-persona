import { resolve } from "node:path";
import { defineConfig } from "vitest/config";

export default defineConfig({
  css: { modules: { generateScopedName: "[local]", localsConvention: "camelCase" } },
  resolve: {
    alias: {
      "@": resolve(import.meta.dirname, "src"),
      "@watermark-tab": resolve(import.meta.dirname, "src/features/watermark/components/watermark-tab.tsx"),
    },
  },
  test: {
    isolate: false,
    css: { include: /\.module\.scss$/, modules: { classNameStrategy: "scoped" } },
    root: import.meta.dirname,
    include: ["test/**/*.test.ts"],
  },
});
