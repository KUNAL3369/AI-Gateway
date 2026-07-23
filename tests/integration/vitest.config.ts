import { defineConfig } from "vitest/config";
import path from "node:path";

export default defineConfig({
  resolve: {
    alias: {
      "@aigateway/core": path.resolve(__dirname, "./stubs/core.ts"),
      "@aigateway/provider": path.resolve(__dirname, "./stubs/provider.ts"),
    },
  },
  test: {
    globals: true,
    environment: "node",
    include: ["**/*.test.ts"],
    testTimeout: 15000,
    hookTimeout: 15000,
  },
});
