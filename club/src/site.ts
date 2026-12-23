/**
 * The only module that talks to `/_kitshn/`: the rows, pictures, preferences and hooks of the site, with their types.
 *
 * Live updates stay off (`live: false`): they would show every visitor the names of the members who are online. The
 * client reads again when the window gets the focus.
 */
import { createHooks } from "kitshn/react";
import { createSite, loadSdk, type Me, type Row, type Upload } from "kitshn/site";
import { reach } from "./errors";
import { readers, type Collection, type JoinRequest, type Kept, type Rows } from "./model/rows";
import type { DeviceAction, DeviceAnswer } from "./notifications";

export type { Me };
export type AlbumPage = { title: string; description: string; imageUrl: string; date: string; dateIso: string | null };

/** What the Worker tells the other members about (worker/src/index.ts writes the text). */
type News =
  | { type: "album_created"; title: string; url: string; imageUrl: string; crew: string[] }
  | { type: "crew_member_added"; name: string }
  | { type: "meme_uploaded"; memeId: string };

type Contract = {
  collections: Rows & { requests: JoinRequest };
  queries: Record<never, never>;
  keys: "crew_sort";
  hooks: { meta: { url: string }; push: DeviceAction; notify: News; broadcast: { title: string; body: string } };
  queuedHooks: "notify" | "broadcast";
  ops: Record<never, never>;
};

const site = createSite<Contract>({ live: false });
export const { useMe, useRelease } = createHooks(site);
export const { login, logout, me, watch } = site;
/** The sign-in for another tab, for somebody whose session ends while they type. */
export const SIGN_IN_PAGE = "/_kitshn/login?next=%2Fcrew";

/**
 * Runs a write. kitshn refuses one ("Account changed") when it learns only then that somebody signed in again. A person who
 * comes back from the sign-in and saves at once would see that, so this asks first who it is.
 */
const write = <T>(request: () => Promise<T>) => reach(async () => (await me(), request()));

// ── Rows ────────────────────────────────────────────────────────────────────

/** The row as the pages use it, or null for one that no page could show. */
function kept<C extends Collection>(name: C, { id, data, createdBy, createdAt, revision = "" }: Row<unknown>): Kept<Rows[C]> | null {
  const read = readers[name](data);
  return read && { ...read, id, createdBy, createdAt, revision };
}

/** Every row of a collection. */
export async function readRows<C extends Collection>(name: C): Promise<Kept<Rows[C]>[]> {
  const rows: Kept<Rows[C]>[] = [];
  let cursor: string | null = null;
  do {
    const page = await reach(() => site.collection(name).list({ limit: 200, cursor }));
    rows.push(...page.rows.map((row) => kept(name, row)).filter((row) => row !== null));
    cursor = page.cursor;
  } while (cursor);
  return rows;
}

// The pages write through club-data.ts, which keeps the rows in memory up to date.

export const addRow = async <C extends Collection>(name: C, data: Rows[C]) =>
  kept(name, await write(() => site.collection(name).add(data as Contract["collections"][C])))!;

/** Changes the given fields, unless the row has another revision by now (status 409). */
export const changeRow = async <C extends Collection>(name: C, { id, revision }: { id: string; revision: string }, fields: Partial<Rows[C]>) =>
  kept(name, await write(() =>
    site.collection(name).patch(id, fields as Parameters<ReturnType<typeof site.collection<C>>["patch"]>[1], { ifRevision: revision }),
  ))!;

export const removeRow = (name: Collection, { id, revision }: { id: string; revision: string }) =>
  write(() => site.collection(name).delete(id, { ifRevision: revision }));

// ── Join requests ───────────────────────────────────────────────────────────

export const askToJoin = (email: string) => write(() => site.collection("requests").add({ email }));
export const joinRequests = () => reach(() => site.collection("requests").list({ limit: 50, includeTotal: true }));
export const removeJoinRequest = (id: string) => write(() => site.collection("requests").delete(id));

// ── Preferences of a member ─────────────────────────────────────────────────

/** What the member saved, or null before the first time. */
export const readPreference = (key: Contract["keys"]): Promise<unknown> =>
  reach(() => site.kv(key, "me").get()).then(
    ({ value }) => value,
    (error) => (error.status === 404 ? null : Promise.reject(error)),
  );
export const savePreference = (key: Contract["keys"], value: Record<string, string>) => write(() => site.kv(key, "me").set(value));
export const clearPreferences = () => write(() => site.kv("crew_sort", "me").delete());

// ── Pictures ────────────────────────────────────────────────────────────────

/** The two calls of the SDK that `kitshn/site` has no type for. */
type Files = { upload(file: Blob, options: { filename: string }): Promise<Upload>; deleteUpload(id: string): Promise<null> };
const files = async () => (await loadSdk()) as unknown as Files;

/** Stores a file and gives its id. */
export const upload = async (file: Blob, filename: string): Promise<string> =>
  (await reach(async () => (await files()).upload(file, { filename }))).id;
export const deleteUpload = (id: string) => reach(async () => (await files()).deleteUpload(id));

// ── The Worker ──────────────────────────────────────────────────────────────

/** Asks the Worker and waits. It answers `{ ok: false, error }` with a reason that a person can read. */
async function askWorker<T>(hook: "meta" | "push", payload: Contract["hooks"][typeof hook]): Promise<T> {
  const answer = await write(() => site.hook(hook, payload));
  if (!("body" in answer)) throw new Error("The club service gave no answer.");
  const body = answer.truncated ? null : (JSON.parse(answer.body) as { ok: boolean; error?: string });
  if (!body?.ok) throw new Error(body?.error ?? "The answer of the club service was too long.");
  return body as T;
}

export const readAlbumPage = async (url: string) => (await askWorker<{ meta: AlbumPage }>("meta", { url })).meta;
export const askDevice = <A extends DeviceAction>(action: A) => askWorker<DeviceAnswer<A>>("push", action);

/** Tells the members about something new. The thing itself is saved, so a failure here stays out of the way. */
export function tellMembers(news: News) {
  site.hook("notify", news).catch((error: unknown) => console.warn("No notification went out.", error));
}
export const announce = (title: string, body: string) => write(() => site.hook("broadcast", { title, body }));

