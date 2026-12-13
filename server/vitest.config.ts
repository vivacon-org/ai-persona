import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    projects: [
      {
        test: {
          name: "unit",
          root: import.meta.dirname,
          include: ["test/**/*.test.ts"],
          exclude: ["test/worker.test.ts"],
          setupFiles: ["test/no-network.ts"],
        },
      },
      {
        test: {
          name: "worker",
          root: import.meta.dirname,
          include: ["test/worker.test.ts"],
          testTimeout: 30_000,
          hookTimeout: 60_000,
        },
      },
    ],
  },
});
