import { cfApp, compose, defineApps, site, value } from "kitshn";
import { demoData, demoHooks } from "./demo/site.recipe.ts";

/**
 * The Worker card of `demoapi`, which the hooks of the demo site call (demo/README.md).
 */
const DEMO_API_CARD = "app-climbing-999493699-demoapi-prod";

// A stateful singleton (one DuckDB with the club's data in /data), so only main deploys and there are no pull
// request previews. Open to everyone through its Room on the kitshn map, as before. The key `app` keeps its card.
const app = compose({
  hostname: ["climbing", "onion-climbers.com"],
});

// A serverless demo of the same club app, on cards of its own in the Room Private (owner only): a tiny Worker for the
// two jobs that a site cannot do, and an Active Site for the pages and the data. It shares nothing with `app`.
const demoapi = cfApp({
  card: DEMO_API_CARD,
  main: "demo/worker/src/index.ts",
  compatibilityDate: "2026-11-01",
  build: "npm ci --prefix demo --omit=dev --no-audit --no-fund",
  hostname: "climbing-demo-api",
  kv: ["PUSH_DEVICES"],
  // VAPID_PRIVATE_KEY_B64 of the Worker card: a key pair of the demo's own (scripts/generate_vapid_keys.py).
  secrets: true,
  env: { VAPID_SUBJECT: value.string({ default: "mailto:climbing@yarden-zamir.com" }) },
});

const demo = site({
  card: "app-climbing-999493699-demo-prod",
  output: "demo/dist",
  build: "sh demo/build-site.sh",
  hostname: "climbing-demo",
  ...demoData,
  hooks: demoHooks(DEMO_API_CARD),
  needs: [demoapi],
});

export default defineApps({ app, demoapi, demo });
