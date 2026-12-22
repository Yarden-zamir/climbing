import { createHash } from "node:crypto";
import { cpSync } from "node:fs";
import { fileURLToPath } from "node:url";
import react from "@vitejs/plugin-react";
import { build, defineConfig, type Plugin } from "vite";

const here = (path: string) => fileURLToPath(new URL(path, import.meta.url));
const OUT = here("dist");

/** The diagram of the knowledge page. A daily job of the repository writes both files (scripts/snapshot_knowledge.py). */
const knowledge: Plugin = {
  name: "club:knowledge",
  configureServer(server) {
    // `npm run dev` serves them from where they are.
    server.middlewares.use((request, _response, next) => {
      if (/^\/static\/knowledge-\w+\.webp/.test(request.url ?? "")) request.url = `/@fs${here("..")}${request.url}`;
      next();
    });
  },
  writeBundle() {
    for (const name of ["knowledge-preview.webp", "knowledge-full.webp"])
      cpSync(here(`../static/${name}`), `${OUT}/static/${name}`);
  },
};

/**
 * Builds sw/sw.ts to /sw.js, with the list of files that make up the app. It is one classic script without imports:
 * a phone with the old app fetches /sw.js as a classic script, and must be able to run it.
 */
const serviceWorker: Plugin = {
  name: "club:service-worker",
  apply: "build",
  async writeBundle(_options, bundle) {
    const files = Object.values(bundle);
    const hash = createHash("sha256");
    for (const file of files) hash.update(file.type === "chunk" ? file.code : file.source);
    const shell = files.map((file) => `/${file.fileName}`).filter((name) => /\.(js|css|woff2)$/.test(name));
    await build({
      configFile: false,
      publicDir: false,
      logLevel: "warn",
      define: { __SHELL__: JSON.stringify(shell), __RELEASE__: JSON.stringify(hash.digest("hex").slice(0, 12)) },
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
  plugins: [react(), knowledge, serviceWorker],
  build: { outDir: OUT, emptyOutDir: true, assetsInlineLimit: 0 },
});
