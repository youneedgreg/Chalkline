import { defineConfig } from "vitest/config";

// The core logic lives in Assets/Scripts/Core and runs unchanged in the Lens and in these tests.
export default defineConfig({
  test: {
    include: ["test/**/*.test.ts"],
    coverage: {
      provider: "v8",
      allowExternal: true,
      include: ["**/Scripts/Core/**/*.ts"],
      reporter: ["text", "json-summary"],
      thresholds: { lines: 85 },
    },
  },
});
