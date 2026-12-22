import { cloudflareTest } from "@cloudflare/vitest-plugin";
import { defineConfig } from "vitest/config";

export default defineConfig({
  // The Worker runs in workerd, so HTMLRewriter, WebCrypto and KV are the real ones.
  plugins: [
    cloudflareTest({
      main: "./src/index.ts",
      miniflare: { compatibilityDate: "2026-11-01", kvNamespaces: ["PUSH_DEVICES"] },
    }),
  ],
});
