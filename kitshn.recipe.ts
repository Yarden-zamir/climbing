import { action, cfApp, compose, defineApps, param, secret, site, value } from "kitshn";
import { clubData, clubHooks } from "./club/site.recipe.ts";
import { demoData, demoHooks } from "./demo/site.recipe.ts";

/** The card of `worker`, which the hooks of both sites call. */
const WORKER_CARD = "app-climbing-999493699-demoapi-prod";

// A stateful singleton (one DuckDB with the club's data in /data), so only main deploys and there are no pull
// request previews. Open to everyone through its Room on the kitshn map, as before. The key `app` keeps its card.
const app = compose({
  hostname: ["climbing", "onion-climbers.com"],
  // Each deployment replaces the repository parameter list. The club still requires these
  // settings after a demo deployment, including for a restart from the map.
  env: {
    BASE_URL: secret.string({ minLength: 1, preview: false }),
    SECRET_KEY: secret.string({ minLength: 1, preview: false }),
    GOOGLE_CLIENT_ID: secret.string({ minLength: 1, preview: false }),
    GOOGLE_CLIENT_SECRET: secret.string({ minLength: 1, preview: false }),
    VAPID_PRIVATE_KEY_B64: secret.string({ minLength: 1, preview: false }),
    VAPID_PUBLIC_KEY_B64: secret.string({ minLength: 1, preview: false }),
  },
  // Keep Kitshn's paused backup of /data, including DuckDB and its WAL. A dump command skips the pause.
  actions: {
    health: action({
      title: "Check club service",
      level: "control",
      service: "app",
      run: () => ["uv", "run", "--no-sync", "scripts/club_checks.py", "health"],
    }),
    check_snapshot: action({
      title: "Check the latest local DuckDB snapshot",
      level: "control",
      service: "app",
      params: { max_hours: param.int({ min: 1, max: 336 }) },
      run: ({ max_hours }) => ["uv", "run", "--no-sync", "scripts/club_checks.py", "snapshot", `${max_hours}`],
    }),
  },
});

// The two jobs that a site cannot do: read the page of a Google Photos album, and send Web Push (worker/README.md).
const worker = cfApp({
  card: WORKER_CARD,
  main: "worker/src/index.ts",
  compatibilityDate: "2026-11-01",
  build: "npm ci --prefix worker --omit=dev --no-audit --no-fund",
  hostname: "climbing-demo-api",
  kv: ["PUSH_DEVICES"],
  // VAPID_PRIVATE_KEY_B64 of the Worker card: a key pair of its own (scripts/generate_vapid_keys.py).
  secrets: true,
  env: { VAPID_SUBJECT: value.string({ default: "mailto:climbing@yarden-zamir.com" }) },
});

// The club as one Active Site (club/README.md). It replaces `app`: https://github.com/Yarden-zamir/climbing/issues/58
// A deploy gives nobody access, so the site stays private until its owner draws a Wire on the kitshn map.
const club = site({
  output: "club/dist",
  build: "npm ci --prefix club --no-audit --no-fund && npm run --prefix club build",
  hostname: "climbing-next",
  spa: true,
  ...clubData,
  hooks: clubHooks(WORKER_CARD),
  needs: [worker],
});

// A new key and origin keep the old private site's database, uploads and browser caches private.
const clubdemo = site({
  // First deploy privately. Grant public view on this card after checking the active request limits.
  output: "demo/dist",
  build: "sh demo/build-site.sh",
  hostname: "climbing-club-demo",
  ...demoData,
  hooks: demoHooks(WORKER_CARD),
  needs: [worker],
});

export default defineApps({ app, worker, club, clubdemo });
