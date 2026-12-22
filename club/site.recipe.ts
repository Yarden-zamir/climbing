/**
 * The rules of the club: who may read, add and change what. kitshn checks them on every request, so no page decides
 * about permission. A page only hides what these rules would refuse (src/model/access.ts).
 *
 * `view` is everyone who can open the site, `use` a member, `control` an administrator, `author` the member who added
 * the row. Nothing here opens the site: a new card belongs to its owner until a Wire on the kitshn map says otherwise.
 */
const byMembers = { read: "view", create: "use", update: "author | control", delete: "author | control" } as const;
const byAdministrators = { read: "view", create: "control", update: "control", delete: "control" } as const;

const text = { type: "string" } as const;
/** The fields that no row can do without. kitshn shapes hold single values, so src/model/rows.ts reads the lists. */
const shape = <const F extends Record<string, typeof text>>(fields: F) => ({ fields, allowExtra: true });

export const clubData = {
  // Personal keys hold the preferences of a member. Shared keys are open to every member: the club uses none.
  kv: true,
  collections: {
    crew: { rules: byMembers, shape: shape({ name: text }) },
    albums: { rules: byMembers, shape: shape({ url: text, title: text }) },
    locations: { rules: byMembers, shape: shape({ name: text }) },
    memes: { rules: byMembers },
    // The names of skills, achievements and attributes that the forms offer.
    catalog: { rules: byAdministrators, shape: shape({ kind: text, name: text }) },
    // Somebody without access asks for it. Only administrators read who asked.
    requests: {
      rules: { read: "control", create: "view", update: "none", delete: "control" },
      shape: { fields: { email: text } },
      createRateLimit: { max: 3, windowSec: 60 },
      maxCreateBodyBytes: 1024,
    },
  },
  uploads: {
    enabled: true,
    read: "view",
    create: "use",
    delete: "author | control",
    maxBytes: 10_000_000,
    maxTotalBytes: 1_000_000_000,
  },
} as const;

/** The calls to the Worker (worker/README.md), which does what a site cannot: read Google Photos and send Web Push. */
export const clubHooks = (cardId: string) =>
  ({
    // The page waits for the answer of these two.
    meta: {
      target: { kind: "card", cardId, path: "/get-meta" },
      level: "use",
      rateLimit: { max: 60, windowSec: 60 },
      maxBodyBytes: 4096,
    },
    push: {
      target: { kind: "card", cardId, path: "/push" },
      level: "use",
      rateLimit: { max: 60, windowSec: 60 },
      maxBodyBytes: 8192,
    },
    // kitshn queues these two and tries again while the Worker fails.
    notify: {
      target: { kind: "card", cardId, path: "/push/send" },
      level: "use",
      rateLimit: { max: 20, windowSec: 60 },
      maxBodyBytes: 16384,
      delivery: "queue",
      maxAttempts: 5,
    },
    broadcast: {
      target: { kind: "card", cardId, path: "/push/broadcast" },
      level: "control",
      delivery: "queue",
      maxAttempts: 5,
    },
  }) as const;
