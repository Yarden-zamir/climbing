// Anonymous and pending visitors read the bundled samples. Only the owner reads join requests.
// Shared state and presence would expose member activity on a public site.
const members = { read: "use", create: "use", update: "author | control", delete: "author | control" } as const;

export const demoData = {
  kv: true,
  collections: {
    requests: {
      rules: { create: "view", read: "control", update: "none", delete: "control" },
      createRateLimit: { max: 3, windowSec: 60 },
      maxCreateBodyBytes: 1024,
    },
    catalog: { rules: { read: "use", create: "control", update: "control", delete: "control" } },
    albums: { rules: members, indexes: ["url", "location"] },
    crew: { rules: members, indexes: ["name"] },
    memes: { rules: members },
    locations: { rules: members, indexes: ["name"] },
  },
  uploads: { enabled: true, read: "use", create: "use", maxBytes: 10_000_000, maxTotalBytes: 1_000_000_000, delete: "author | control" },
} as const;

/** The paths of the demo Worker that the hooks of the site call (demo/worker/src/index.ts). */
export const demoHooks = (cardId: string) =>
  ({
    // Sync: the page waits for the album preview and for its push subscription.
    meta: { target: { kind: "card", cardId, path: "/get-meta" }, rateLimit: { max: 30, windowSec: 60 }, maxBodyBytes: 4096 },
    push: { target: { kind: "card", cardId, path: "/push" }, level: "use", rateLimit: { max: 60, windowSec: 60 }, maxBodyBytes: 8192 },
    // Queued: a page reports an event and moves on; kitshn retries the fan-out while the Worker fails.
    notify: { target: { kind: "card", cardId, path: "/push/send" }, rateLimit: { max: 20, windowSec: 60 }, maxBodyBytes: 16384, delivery: "queue", maxAttempts: 5 },
    broadcast: {
      target: { kind: "card", cardId, path: "/push/broadcast" },
      delivery: "queue",
      maxAttempts: 5,
      level: "control",
    },
  }) as const;
