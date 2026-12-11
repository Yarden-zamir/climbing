import { cfApp, compose, defineApps, site, value } from "kitshn";
import { demoData, demoHooks } from "./demo/site.recipe.ts";

/**
 * The Worker card of `demoapi`, which the hooks of the demo site call. kitshn picks the id when the Owner approves the
 * first deploy of `demoapi`; paste it here afterwards (demo/README.md). While it is null, the demo site deploys with
 * no hooks: albums get no preview and no push goes out, and everything else works.
 */
const DEMO_API_CARD: string | null = null;

// A stateful singleton (one DuckDB with the club's data in /data), so only main deploys and there are no pull
// request previews. Open to everyone through its Room on the kitshn map, as before. The key `app` keeps its card.
const app = compose({
  hostname: ["climbing", "onion-climbers.com"],
});

// A serverless demo of the same club app, on cards of its own in the Room Private (owner only): a tiny Worker for the
// two jobs that a site cannot do, and an Active Site for the pages and the data. It shares nothing with `app`.
const demoapi = cfApp({
  main: "demo/worker/src/index.ts",
  compatibilityDate: "2026-11-01",
  build: "npm ci --prefix demo --omit=dev --no-audit --no-fund",
  hostname: "climbing-demo-api",
  kv: ["PUSH_DEVICES"],
  // VAPID_PRIVATE_KEY_B64 of the Worker card: a key pair of the demo's own (scripts/generate_vapid_keys.py).
  secrets: true,
  env: { VAPID_SUBJECT: value.string({ default: "mailto:climbing@yarden-zamir.com" }) },
  suggest: { room: "Private" },
});

const demo = site({
  output: "demo/dist",
  build: "sh demo/build-site.sh",
  hostname: "climbing-demo",
  suggest: { room: "Private" },
  ...demoData,
  ...(DEMO_API_CARD === null ? {} : { hooks: demoHooks(DEMO_API_CARD), needs: [demoapi] }),
});

export default defineApps({ app, demoapi, demo });
