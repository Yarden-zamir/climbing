// The data side of the demo Active Site, kept apart from kitshn.recipe.ts so the tests read it (demo/test). It imports
// nothing, so Node loads it as a plain helper of the recipe. The rows replace the DuckDB tables of schema.sql:
//   albums     albums + album_crew (crew is a list of names in the row)
//   crew       climbers + climber_skills/achievements/tags (lists in the row), the face is an upload
//   memes      memes, the image is an upload
//   locations  locations + location_attributes (an object in the row)
// The default row rules (read view, create use, update and delete author | control) stand in for ownership.py:
// the person who adds a row owns it, and `control` on the site is the admin role. The state document holds what has no row
// (`catalog`: custom skills, achievements and location attributes; `people`: names for the Admin page), and the
// personal key `preferences` holds each member's preferences. demo/shim/api.js derives climbs, levels and "new" badges in the page.
export const demoData = {
  live: true,
  state: true,
  kv: true,
  collections: {
    albums: { indexes: ["url", "location"] },
    crew: { indexes: ["name"] },
    memes: {},
    locations: { indexes: ["name"] },
  },
  uploads: { enabled: true, maxBytes: 10_000_000, maxTotalBytes: 1_000_000_000, delete: "author | control" },
} as const;

/** The paths of the demo Worker that the hooks of the site call (demo/worker/src/index.ts). */
export const demoHooks = (cardId: string) =>
  ({
    // Sync: the page waits for the album preview and for its push subscription.
    meta: { target: { kind: "card", cardId, path: "/get-meta" } },
    push: { target: { kind: "card", cardId, path: "/push" } },
    // Queued: a page reports an event and moves on; kitshn retries the fan-out while the Worker fails.
    notify: { target: { kind: "card", cardId, path: "/push/send" }, delivery: "queue", maxAttempts: 5 },
    broadcast: {
      target: { kind: "card", cardId, path: "/push/broadcast" },
      delivery: "queue",
      maxAttempts: 5,
      level: "control",
    },
  }) as const;
