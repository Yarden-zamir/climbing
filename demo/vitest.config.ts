import { cloudflareTest } from "@cloudflare/vitest-plugin";
import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    projects: [
      {
        // The Worker in workerd, so HTMLRewriter, WebCrypto and KV are the real ones.
        plugins: [
          cloudflareTest({
            main: "./worker/src/index.ts",
            miniflare: { compatibilityDate: "2026-11-01", kvNamespaces: ["PUSH_DEVICES"] },
          }),
        ],
        test: { name: "worker", include: ["worker/test/**/*.test.ts"] },
      },
      {
        // The browser modules of the site that hold no DOM code.
        test: { name: "site", include: ["test/**/*.test.js"], environment: "node" },
      },
    ],
  },
});
