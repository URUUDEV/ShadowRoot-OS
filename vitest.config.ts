import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    projects: [
      {
        test: {
          name: "unit",
          include: ["packages/**/*.unit.test.ts", "apps/**/*.unit.test.ts"],
          environment: "node",
        },
      },
      {
        test: {
          name: "integration",
          include: [
            "packages/**/*.integration.test.ts",
            "apps/**/*.integration.test.ts",
          ],
          environment: "node",
          maxWorkers: 2,
          testTimeout: 120000,
          hookTimeout: 120000,
        },
      },
    ],
  },
});
