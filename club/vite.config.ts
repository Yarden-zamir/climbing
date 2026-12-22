import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import react from "@vitejs/plugin-react";
import { build, defineConfig, type Plugin } from "vite";

const here = (path: string) => fileURLToPath(new URL(path, import.meta.url));
const OUT = here("dist");

/**
 * Builds sw/sw.ts to /sw.js, with the files that every page needs and the ones that somebody may never open. It is one classic script without imports:
 * a phone with the old app fetches /sw.js as a classic script, and must be able to run it.
 */
const serviceWorker: Plugin = {
  name: "club:service-worker",
  apply: "build",
  async writeBundle(_options, bundle) {
    const files = Object.values(bundle);
    const hash = createHash("sha256");
    for (const file of files) hash.update(file.type === "chunk" ? file.code : file.source);
    const names = files.map((file) => `/${file.fileName}`).filter((name) => name.startsWith("/assets/"));
    const isShell = (name: string) => /\.(js|css|woff2)$/.test(name);
    await build({
      configFile: false,
      publicDir: false,
      logLevel: "warn",
      define: {
        __SHELL__: JSON.stringify(names.filter(isShell)),
        __ON_DEMAND__: JSON.stringify(names.filter((name) => !isShell(name))),
        __RELEASE__: JSON.stringify(hash.digest("hex").slice(0, 12)),
      },
      build: {
        outDir: OUT,
        emptyOutDir: false,
        rolldownOptions: { input: here("sw/sw.ts"), output: { format: "iife", entryFileNames: "sw.js" } },
      },
    });
  },
};

export default defineConfig({
  root: here("."),
  plugins: [react(), serviceWorker],
  // The pictures of the knowledge page are in the folder of the old app.
  server: { fs: { allow: [here("..")] } },
  build: { outDir: OUT, emptyOutDir: true, assetsInlineLimit: 0 },
});
