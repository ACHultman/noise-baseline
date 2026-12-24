import { fileURLToPath } from "node:url";

import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    // Run from the repository root with --config mcp/vitest.config.ts.
    root: fileURLToPath(new URL(".", import.meta.url)),
    include: ["test/**/*.test.ts"],
    // test/stdio.test.ts runs the compiled server, so compile it first.
    globalSetup: ["test/build.ts"],
    testTimeout: 20_000,
  },
});
