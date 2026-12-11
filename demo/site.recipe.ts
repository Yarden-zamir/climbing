// The data side of the demo Active Site, kept apart from kitshn.recipe.ts so a test runs its SQL (demo/test). It imports
// nothing, so Node loads it as a plain helper of the recipe. The rows replace the DuckDB tables of schema.sql:
//   albums     albums + album_crew (crew is a list of names in the row)
//   crew       climbers + climber_skills/achievements/tags (lists in the row), the face is an upload
//   memes      memes, the image is an upload
//   locations  locations + location_attributes (an object in the row)
// The default row rules (read view, create use, update and delete author | control) stand in for ownership.py:
// the person who adds a row owns it, and `control` on the site is the admin role.

/**
 * Climbs, first climb and visited locations per climber, as _climber_rows in store.py. A row of `albums` holds its
 * crew as a JSON list, so json_each turns it into one row per climber.
 */
export const CREW_STATS_SQL = `WITH climbs AS (
  SELECT j.value AS name,
         COALESCE(json_extract(a.data_json, '$.dateIso'), date(a.created_at / 1000, 'unixepoch')) AS day,
         NULLIF(json_extract(a.data_json, '$.location'), '') AS location
  FROM rows a, json_each(a.data_json, '$.crew') j
  WHERE a.collection = 'albums'
)
SELECT name,
       COUNT(*) AS climbs,
       MIN(day) AS firstClimb,
       (SELECT json_group_array(location) FROM (SELECT DISTINCT location FROM climbs v WHERE v.name = c.name AND location IS NOT NULL ORDER BY location)) AS locations
FROM climbs c
GROUP BY name`;

export const demoData = {
  live: true,
  collections: {
    albums: { indexes: ["url", "location"] },
    crew: { indexes: ["name"] },
    memes: {},
    locations: { indexes: ["name"] },
  },
  queries: {
    crewstats: { sql: CREW_STATS_SQL },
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
