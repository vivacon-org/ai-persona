import { defineConfig } from "vitest/config";

const watermarkDisabled = process.env.FEATURE_WATERMARK_REMOVAL === "false";

export default defineConfig({
  test: {
    root: ".",
    include: ["test/**/*.test.ts"],
    exclude: watermarkDisabled ? ["test/watermark.test.ts"] : [],
    setupFiles: ["test/no-network.ts"],
  },
});
