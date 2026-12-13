import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    projects: [
      {
        test: {
          name: "unit",
          root: import.meta.dirname,
          include: ["test/**/*.test.ts"],
          exclude: ["test/worker/**"],
          setupFiles: ["test/support/no-network.ts"],
          testTimeout: 15_000,
        },
      },
      {
        test: {
          name: "worker",
          root: import.meta.dirname,
          include: ["test/worker/**/*.test.ts"],
          testTimeout: 30_000,
          hookTimeout: 60_000,
        },
      },
    ],
  },
});
