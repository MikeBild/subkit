import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: {
      "@catalog": fileURLToPath(new URL("../../packages/chat-catalog/src", import.meta.url)),
    },
  },
  root: fileURLToPath(new URL(".", import.meta.url)),
  test: {
    include: ["src/chat/**/*.vitest.ts"],
    environment: "node",
    setupFiles: ["@chat-adapter/tests/setup"],
    pool: "forks",
    maxWorkers: 1,
  },
});
