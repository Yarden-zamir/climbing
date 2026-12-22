import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    projects: [
      // Pure functions: fast, and nothing has to be built.
      { test: { name: "unit", include: ["test/unit/*.test.ts"] } },
      // The built app (npm run build) behind the real rules of kitshn, most of it in a browser.
      { test: { name: "site", include: ["test/site/*.test.ts"], testTimeout: 30_000, hookTimeout: 60_000 } },
    ],
  },
});
