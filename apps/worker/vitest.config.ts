import { defineConfig } from "vitest/config";
import path from "path";

export default defineConfig({
  test: {
    globals: true,
    environment: "node",
    include: ["src/__tests__/**/*.test.ts"],
    testTimeout: 60000,
  },
  resolve: {
    alias: {
      "@codity/db": path.resolve(__dirname, "../../packages/db/src"),
      "@codity/shared": path.resolve(__dirname, "../../packages/shared/src"),
    },
  },
});
