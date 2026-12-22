import { defineConfig } from "vitest/config";

/** One limit for every wait in a test. By default `expect.poll` gives up after a second and the browser waits for eight. */
const expect = { poll: { timeout: 8000 } };

export default defineConfig({
  test: {
    projects: [
      // Pure functions: fast, and nothing has to be built.
      { test: { name: "unit", include: ["test/unit/*.test.ts"] } },
      // The built app (npm run build) behind the real rules of kitshn, most of it in a browser.
      { test: { name: "site", include: ["test/site/*.test.ts"], expect, testTimeout: 30_000, hookTimeout: 60_000 } },
    ],
  },
});
