/** The rows of the club in memory. Every page reads from here, so a change shows up everywhere at once. */
import { DATA_CACHE } from "./caches";
import { isOffline } from "./errors";
import { buildClub, type Club, type StoredClub } from "./model/club";
import type { Collection } from "./model/rows";
import { signal } from "./signal";
import { readAll, watch } from "./site";

const COLLECTIONS: readonly Collection[] = ["crew", "albums", "locations", "memes", "catalog"];
const FRESH_MS = 60_000;

const state = signal<{ club: Club | null; problem: unknown }>({ club: null, problem: null });
export const useClubState = state.use;

let stored: Partial<StoredClub> = {};
/** The number of the last read of each collection, so that a slow old answer never replaces a newer one. */
const reads = new Map<Collection, number>();
let readAt = 0;

const isComplete = (rows: Partial<StoredClub>): rows is StoredClub => COLLECTIONS.every((name) => Array.isArray(rows[name]));
const show = (problem: unknown = null) =>
  state.set({ club: isComplete(stored) ? buildClub(stored) : null, problem });

async function read(name: Collection) {
  const mine = (reads.get(name) ?? 0) + 1;
  reads.set(name, mine);
  const rows = await readAll(name);
  if (reads.get(name) === mine) stored = { ...stored, [name]: rows };
}

export async function refresh(names: readonly Collection[] = COLLECTIONS): Promise<void> {
  try {
    await Promise.all(names.map(read));
    if (names === COLLECTIONS) readAt = Date.now();
    show();
    if (isComplete(stored)) await offlineCopy.write(stored);
  } catch (error) {
    const { status } = error as { status?: number };
    if (status === 401 || status === 403) {
      // This visitor may not read the club any more.
      stored = {};
      await offlineCopy.forget();
    }
    // Offline is normal at a crag, so it is no problem while there is something to read.
    show(state.get().club && isOffline(error) ? null : error);
  }
}

/** Shows the copy of the last visit at once and reads the current rows behind it. */
export async function startClub(): Promise<void> {
  watch((event) => {
    if (event.type === "row") {
      const changed = COLLECTIONS.filter((name) => name === event.collection);
      if (changed.length) void refresh(changed);
    } else if (event.type === "reset" || (event.type === "connected" && Date.now() - readAt > FRESH_MS)) void refresh();
  });
  const current = refresh();
  const copy = await offlineCopy.read();
  // Without a connection the request fails before the copy is there. A visitor whom the site refused gets no copy.
  const { club, problem } = state.get();
  if (copy && !club && (!problem || isOffline(problem))) {
    stored = { ...copy, ...stored };
    show();
  }
  await current;
}

/** The last rows, for a start without a connection: what every visitor can read, and nothing of the member. */
const offlineCopy = {
  key: "/club.json",
  async read(): Promise<StoredClub | null> {
    try {
      const response = await (await caches.open(DATA_CACHE)).match(this.key);
      const copy = (await response?.json()) as Partial<StoredClub> | undefined;
      return copy && isComplete(copy) ? copy : null;
    } catch {
      return null; // A browser without storage starts from the network.
    }
  },
  async write(rows: StoredClub) {
    try {
      await (await caches.open(DATA_CACHE)).put(this.key, Response.json(rows));
    } catch {
      // The app works without the copy.
    }
  },
  async forget() {
    if ("caches" in window) await caches.delete(DATA_CACHE);
  },
};
