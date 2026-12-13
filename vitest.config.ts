import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    projects: [
      {
        test: {
          name: "unit",
          root: ".",
          include: ["test/**/*.test.ts"],
          exclude: ["test/worker.test.ts"],
          setupFiles: ["test/no-network.ts"],
        },
      },
      {
        test: {
          name: "worker",
          root: ".",
          include: ["test/worker.test.ts"],
          testTimeout: 30_000,
          hookTimeout: 60_000,
        },
      },
    ],
  },
});
