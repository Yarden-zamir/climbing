import { defineConfig } from "vitest/config";

// The browser modules of the site that hold no DOM code.
export default defineConfig({ test: { include: ["test/**/*.test.js"], environment: "node" } });
