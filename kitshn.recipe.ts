import { cfApp, defineApps, site, value } from "kitshn";
import { clubData, clubHooks } from "./club/site.recipe.ts";

/** The card of `worker`, which the hooks of the club call. */
const WORKER_CARD = "app-climbing-999493699-demoapi-prod";

// The two jobs that a site cannot do: read the page of a Google Photos album, and send Web Push (worker/README.md).
const worker = cfApp({
  card: WORKER_CARD,
  main: "worker/src/index.ts",
  compatibilityDate: "2026-11-01",
  build: "npm ci --prefix worker --omit=dev --no-audit --no-fund",
  hostname: "climbing-demo-api",
  kv: ["PUSH_DEVICES"],
  // The key of the notifications. worker/README.md says how to make one.
  secrets: true,
  env: { VAPID_SUBJECT: value.string({ default: "mailto:climbing@yarden-zamir.com" }) },
});

// The club as one Active Site (club/README.md). Open to everyone through its Room on the kitshn map.
const club = site({
  output: "club/dist",
  build: "npm ci --prefix club --no-audit --no-fund && npm run --prefix club build",
  hostname: ["climbing", "onion-climbers.com"],
  spa: true,
  ...clubData,
  hooks: clubHooks(WORKER_CARD),
  needs: [worker],
});

export default defineApps({ worker, club });
