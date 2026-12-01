import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["tests/**/*.test.ts"],
    environment: "node",
    reporters: "verbose",
    testTimeout: 20_000,
  },
  resolve: {
    // Tests import modules with the same ".js" suffix the runtime uses; let
    // Vite map those back to the TypeScript sources.
    extensions: [".ts", ".js", ".json"],
  },
});
