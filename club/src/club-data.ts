/** The rows of the club in memory. Every page reads and writes here, so a change shows up everywhere at once. */
import { DATA_CACHE, forgetOfflineCopies } from "./caches";
import { isRefused, Removed, statusOf, Unreachable } from "./errors";
import { buildClub, type Club, type StoredClub } from "./model/club";
import type { Collection, Kept, Rows } from "./model/rows";
import { signal } from "./signal";
import { addRow, changeRow, readRows, removeRow, watch } from "./site";

const COLLECTIONS: readonly Collection[] = ["crew", "albums", "locations", "memes", "catalog"];
const FRESH_MS = 60_000;

const state = signal<{ club: Club | null; problem: unknown }>({ club: null, problem: null });
export const useClubState = state.use;

let stored: Partial<StoredClub> = {};
/** The number of the last read of each collection, so that a slow old answer never replaces a newer one. */
const reads = new Map<Collection, number>();
/** When the site last gave all rows. Zero while there are none, or only the copy of the last visit. */
let readAt = 0;
let refused = false;

const isComplete = (rows: Partial<StoredClub>): rows is StoredClub => COLLECTIONS.every((name) => Array.isArray(rows[name]));
const show = (problem: unknown = null) =>
  state.set({ club: isComplete(stored) ? buildClub(stored) : null, problem });

async function read(name: Collection) {
  const mine = (reads.get(name) ?? 0) + 1;
  reads.set(name, mine);
  const rows = await readRows(name);
  if (reads.get(name) === mine) stored = { ...stored, [name]: rows };
}

export async function refresh(names: readonly Collection[] = COLLECTIONS): Promise<void> {
  try {
    await Promise.all(names.map(read));
    if (names === COLLECTIONS) readAt = Date.now();
    refused = false;
    show();
    if (isComplete(stored)) await offlineCopy.write(stored);
  } catch (error) {
    refused = isRefused(error);
    // Somebody whom the site refuses does not get the copy of another visit. A page that is open stays, with its forms.
    if (refused && !readAt) stored = {};
    // Offline is normal at a crag, so it is no problem while there is something to read.
    show(state.get().club && error instanceof Unreachable ? null : error);
    if (refused) await forgetOfflineCopies();
  }
}

/** Reads a place and its albums again. The result is undefined when somebody deleted the place. */
export async function readLocation(id: string) {
  await refresh(["albums", "locations"]);
  return state.get().club?.locations.find((place) => place.id === id);
}

/** A climber as the site last gave it, or undefined when somebody deleted them. */
export const latestClimber = (id: string) => state.get().club?.crew.find((climber) => climber.id === id);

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
  // Without a connection the request fails before the copy is there.
  if (copy && !refused && !state.get().club) {
    stored = { ...copy, ...stored };
    show();
  }
  await current;
}

// ── Changes ─────────────────────────────────────────────────────────────────

/** Puts a row into the rows in memory, or takes it out. */
function put<C extends Collection>(name: C, id: string, row: Kept<Rows[C]> | null) {
  const others = (stored[name] ?? []).filter((each) => each.id !== id);
  stored = { ...stored, [name]: row ? [...others, row] : others };
  show();
}

/** A row as somebody saw it: the revision says which version that was. */
type Seen = { id: string; revision: string };

/** Says why the club cannot have a row, such as a name that is in use. */
type Taken = (club: Club) => string | null;
/** Nobody tells this window what others add, so it reads the rows again before a name counts as free. */
async function refuseTaken(name: Collection, taken: Taken) {
  await refresh([name]);
  const { club } = state.get();
  const reason = club && taken(club);
  if (reason) throw new Error(reason);
}

/** Adds a row. */
export async function add<C extends Collection>(name: C, data: Rows[C], taken?: Taken): Promise<Kept<Rows[C]>> {
  if (taken) await refuseTaken(name, taken);
  const row = await addRow(name, data);
  put(name, row.id, row);
  return row;
}

/**
 * Changes the given fields of a row that a person saw. Pass the row as it was when they opened the form: when somebody
 * else changed it since, the site refuses this (status 409), and nobody loses anything.
 */
export async function change<C extends Collection>(name: C, row: Seen, fields: Partial<Rows[C]>, taken?: Taken): Promise<void> {
  if (taken) await refuseTaken(name, taken);
  put(name, row.id, await current(name, row, changeRow(name, row, fields)));
}

export async function remove(name: Collection, row: Seen): Promise<void> {
  await current(name, row, removeRow(name, row));
  put(name, row.id, null);
}

/** Reads the rows again after a refusal, because they can be old. The next form then starts from the new ones. */
async function current<T>(name: Collection, { id }: Seen, write: Promise<T>): Promise<T> {
  try {
    return await write;
  } catch (error) {
    if (![403, 404, 409].includes(statusOf(error) ?? 0)) throw error;
    await refresh([name]);
    // A row that is gone has no author, so kitshn tells a member only that the rules do not let them change it.
    throw stored[name]?.some((row) => row.id === id) ? error : new Removed();
  }
}

/** The rows of the last visit, for a start without a connection: what every visitor can read, and nothing of the member. */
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
      await (await caches.open(DATA_CACHE)).put(this.key, new Response(JSON.stringify(rows))); // Safari has Response.json since iOS 17.
    } catch {
      // The app works without the copy.
    }
  },
};
