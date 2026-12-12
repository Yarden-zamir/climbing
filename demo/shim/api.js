// The FastAPI routes of the club app (routes/*.py), answered in the browser over the demo's Active Site: rows, shared
// and personal keys, uploads and the hooks of the demo Worker. demo/shim.js sends every `/api/*` and `/get-meta`
// request of the unchanged static/ pages here. Each answer has the JSON shape of the club app's route.
import {
  HttpError,
  attributeObject,
  authUserOf,
  catalogOf,
  cleanItems,
  crewList,
  enrichedAlbums,
  exportOf,
  imageIndexOf,
  itemName,
  learnedItems,
  locationFields,
  locationsList,
  memesList,
  parseAlbumDate,
  permissionsOf,
  replaceItems,
  roleOf,
  rowId,
  validateAlbumUrl,
  validateName,
} from "./model.js";

const COLLECTIONS = ["albums", "crew", "memes", "locations"];
/** The list routes that show each collection; a change by someone else refreshes them (api.js onListUpdated). */
const LIST_PATHS = {
  albums: ["/api/albums/enriched", "/api/crew", "/api/locations"],
  crew: ["/api/crew", "/api/albums/enriched"],
  memes: ["/api/memes"],
  locations: ["/api/locations"],
};
/**
 * A cached list is read again after this long, unless it was read after the live socket (re)connected: from then on
 * the socket's row events keep it fresh.
 */
const CACHE_MS = 5000;
const NOTIFICATION_TYPES = ["album_created", "crew_member_added", "meme_uploaded", "system_announcements"];
const PERMISSION_DESCRIPTIONS = {
  can_create_albums: "Create new photo albums",
  can_create_crew: "Add new crew members",
  can_create_memes: "Upload memes",
  can_edit_own_resources: "Edit your own content",
  can_delete_own_resources: "Delete your own content",
  can_edit_all_resources: "Edit any content (admin)",
  can_delete_all_resources: "Delete any content (admin)",
  can_manage_users: "Manage users and permissions (admin)",
};

const ok = (body, status = 200, headers = {}) => ({ status, body, headers });

/**
 * @param kitshn  the default export of /_kitshn/sdk.js
 * @param env     what the browser gives: `now`, `storage` (localStorage), `session` (sessionStorage), `shrinkFace(file)`,
 *                `push` ({ subscription(), showNotification(payload) }), `onImages(index)`, `onListsChanged(paths)`
 */
export function createApi(kitshn, env) {
  const now = env.now ?? Date.now;
  const cache = new Map();
  /** The row events that arrive while this page writes that row, by `collection/id`; the write's answer sorts them. */
  const held = new Map();
  const tempFaces = new Map();
  const connectedAt = new Map();
  let mePromise = null;

  // ── Rows ──────────────────────────────────────────────────────────────────

  const me = () => (mePromise ??= kitshn.me().catch(() => ({ signedIn: false })));

  async function listAll(name) {
    const out = [];
    let cursor = null;
    do {
      const page = await kitshn.collection(name).list({ limit: 200, ...(cursor ? { cursor } : {}) });
      out.push(...page.rows);
      cursor = page.cursor;
    } while (cursor);
    return out;
  }

  /** Every row of a collection: from the cache while the live socket keeps it fresh, else read again. */
  async function rows(name) {
    const entry = cache.get(name);
    const fresh = (e) => e.loadedAt >= (connectedAt.get(name) ?? Infinity) || now() - e.loadedAt < CACHE_MS;
    if (entry && (entry.promise || fresh(entry))) {
      if (entry.promise) await entry.promise;
      return [...cache.get(name).rows.values()];
    }
    const promise = listAll(name).then(
      (list) => {
        // A row event during the read may be missing from the list: then the next read lists again.
        const missed = cache.get(name)?.missed === true;
        cache.set(name, { rows: new Map(list.map((row) => [row.id, row])), loadedAt: missed ? 0 : now(), promise: null });
        if (name === "crew" || name === "memes") publishImages();
      },
      (error) => {
        cache.delete(name);
        throw error;
      },
    );
    cache.set(name, { rows: entry?.rows ?? new Map(), loadedAt: 0, promise });
    await promise;
    return [...cache.get(name).rows.values()];
  }

  const all = () => Promise.all(COLLECTIONS.map(rows)).then(([albums, crew, memes, locations]) => ({ albums, crew, memes, locations }));

  function publishImages() {
    const crew = cache.get("crew")?.rows;
    const memes = cache.get("memes")?.rows;
    env.onImages?.(imageIndexOf([...(crew?.values() ?? [])], [...(memes?.values() ?? [])]));
  }

  /**
   * Puts a row (or its removal, `row` null) into the cache when it is news: a newer version, or a delete of a row
   * the cache holds. Answers whether it was news, so a row event of this page's own write changes nothing.
   */
  function applyRow(name, id, row) {
    const entry = cache.get(name);
    if (!entry) return false;
    if (entry.promise) {
      // A row event during the read may be missing from the list: the next read lists again.
      entry.missed = true;
      return true;
    }
    const current = entry.rows.get(id);
    if (row ? current && current.version >= row.version : !current) return false;
    if (row) entry.rows.set(id, row);
    else entry.rows.delete(id);
    if (name === "crew" || name === "memes") publishImages();
    return true;
  }

  /** A row event of the live socket: someone else's change refreshes the lists that show it. */
  function onRowEvent(name, message) {
    if (applyRow(name, message.id, message.row ?? null)) env.onListsChanged?.(LIST_PATHS[name]);
  }

  for (const name of COLLECTIONS) {
    kitshn.collection(name).subscribe((message) => {
      if (message.type === "connected") connectedAt.set(name, now());
      else if (held.has(`${name}/${message.id}`)) held.get(`${name}/${message.id}`).push(message);
      else onRowEvent(name, message);
    });
  }

  /** One write of a row; the cache takes the answer at once, so the page reads its own change. */
  async function write(name, id, run) {
    const key = `${name}/${id}`;
    held.set(key, []);
    let result;
    try {
      result = await run(kitshn.collection(name));
      if (result && typeof result === "object" && "data" in result) applyRow(name, result.id, result);
      else if (result === null) applyRow(name, id, null);
      else cache.delete(name);
    } catch (error) {
      throw httpErrorOf(error);
    } finally {
      const events = held.get(key);
      held.delete(key);
      // The event of this write now matches the cache; any other one is someone else's.
      for (const message of events) onRowEvent(name, message);
    }
    return result;
  }

  const add = (name, data, id) => write(name, id, (c) => c.add(data, id ? { id } : undefined));
  const patch = (name, row, change) => write(name, row.id, (c) => c.patch(row.id, change));
  const remove = (name, id) => write(name, id, (c) => c.delete(id));

  /** Patches each row that `change` changes; a refused row (another member's) counts, the rest still go through. */
  async function patchEach(name, list, change) {
    let refused = 0;
    for (const row of list) {
      const next = change(row);
      if (next === null) continue;
      await patch(name, row, next).catch((error) => {
        if (error.status !== 403) throw error;
        refused += 1;
      });
    }
    return refused;
  }

  const crewByName = async (name) => (await rows("crew")).find((row) => row.data.name === name) ?? null;
  const albumByUrl = async (url) => (await rows("albums")).find((row) => row.data.url === url) ?? null;
  const locationByName = async (name) => (await rows("locations")).find((row) => row.data.name === name) ?? null;

  // ── The shared state document and personal keys ───────────────────────────
  // The state document holds what has no row: `catalog` (custom skills, achievements and location attributes) and
  // `people` (names for the Admin page). It always exists to a reader, so reading it never answers 404.

  async function readState(field) {
    try {
      return (await kitshn.state().get()).value?.[field] ?? {};
    } catch {
      return {};
    }
  }

  async function patchState(change) {
    try {
      await kitshn.state().patch(change);
    } catch (error) {
      throw httpErrorOf(error);
    }
  }

  const catalog = () => readState("catalog");

  /** Each signed-in member writes their name once a session, so the Admin page can list the people of the club. */
  async function recordVisit(user) {
    try {
      if (env.session?.getItem("demo_people_seen") === user.id) return;
      await kitshn.state().patch({ people: { [user.id]: { name: user.name, lastSeen: new Date(now()).toISOString() } } });
      env.session?.setItem("demo_people_seen", user.id);
    } catch {
      // A reader cannot write; the list then misses them, as the club app's list misses unapproved users.
    }
  }

  // ── Callers ───────────────────────────────────────────────────────────────

  async function authUser() {
    const answer = authUserOf(await me());
    if (answer.authenticated && answer.user.role !== "pending") recordVisit(answer.user);
    return answer;
  }

  /** require_auth: a signed-in caller, else 401 (static/js/api.js then offers the sign-in). */
  async function requireUser() {
    const { user } = await authUser();
    if (!user) throw new HttpError(401, "Authentication required");
    return user;
  }

  async function requireMember() {
    const user = await requireUser();
    if (user.role === "pending") throw new HttpError(403, "This needs use on the demo site: ask its owner for a Wire on the kitshn map.");
    return user;
  }

  async function requireAdmin() {
    const user = await requireUser();
    if (user.role !== "admin") throw new HttpError(403, "Admin access required");
    return user;
  }

  // ── Hooks of the demo Worker (demo/worker/src/index.ts) ─────────────────

  async function worker(hook, payload) {
    let result;
    try {
      result = await kitshn.hook(hook, payload);
    } catch (error) {
      throw new HttpError(error.status === 404 ? 503 : 502, error.status === 404 ? "The demo API is not connected yet (demo/README.md)." : `The demo API is not reachable: ${error.message}`);
    }
    try {
      return typeof result.body === "string" ? JSON.parse(result.body) : result.body;
    } catch {
      throw new HttpError(502, "The demo API gave no JSON.");
    }
  }

  async function fetchMeta(url) {
    const answer = await worker("meta", { url });
    if (!answer?.ok) throw new HttpError(answer?.status ?? 502, answer?.error ?? "Could not read the album");
    return answer.meta;
  }

  /** Tells the Worker of an event so it pushes it to every device; best effort, as the background task of the club app. */
  const report = (event) => kitshn.hook("notify", event).catch((error) => console.warn("No push for this event:", error.message));

  // ── Faces ─────────────────────────────────────────────────────────────────

  async function uploadFace(file) {
    const shrunk = env.shrinkFace ? await env.shrinkFace(file) : file;
    try {
      return await kitshn.upload(shrunk);
    } catch (error) {
      throw httpErrorOf(error);
    }
  }

  const deleteUpload = (id) => (id ? kitshn.deleteUpload(id).catch(() => {}) : Promise.resolve());

  const formJson = (form, key) => {
    const text = form?.get?.(key);
    if (text == null || text === "") return [];
    try {
      const value = JSON.parse(text);
      if (Array.isArray(value)) return value;
    } catch {}
    throw new HttpError(400, `${key} must be a JSON list`);
  };
  const fileOf = (form, key) => {
    const file = form?.get?.(key);
    return file && typeof file === "object" && file.size > 0 ? file : null;
  };

  /** Creates a climber row (add_climber); a new person of an album can bring a face from /api/upload-face. */
  async function addClimber({ name, location = [], skills = [], achievements = [], face = null }) {
    const clean = validateName(name);
    if (await crewByName(clean)) throw new HttpError(409, `A crew member named '${clean}' already exists`);
    const data = {
      name: clean,
      homeLocations: location,
      skills: cleanItems(skills, "Skill").map((each) => ({ name: each, learnedIn: null })),
      achievements: cleanItems(achievements, "Achievement").map((each) => ({ name: each, learnedIn: null })),
      tags: [],
      imageUrl: face?.url ?? "",
      uploadId: face?.id ?? null,
    };
    await add("crew", data, await rowId("crew", clean));
    report({ type: "crew_member_added", name: clean, imageUrl: data.imageUrl });
    return clean;
  }

  /** Records what existing crew members learned in an album (record_learned_items); returns what was new. */
  async function applyLearned(albumUrl, learned, crew, newNames) {
    const applied = {};
    for (const item of learned ?? []) {
      const name = String(item.name ?? "").trim();
      const skills = cleanItems(item.skills, "Skill");
      const achievements = cleanItems(item.achievements, "Achievement");
      if (!skills.length && !achievements.length) continue;
      if (newNames.has(name)) continue;
      if (!crew.includes(name)) throw new HttpError(400, `'${name}' is not in this album's crew, so nothing can be learned there`);
      const row = await crewByName(name);
      if (!row) throw new HttpError(400, `Climber not found: ${name}`);
      const newSkills = learnedItems(row.data.skills, skills, albumUrl);
      const newAchievements = learnedItems(row.data.achievements, achievements, albumUrl);
      if (newSkills.length || newAchievements.length) {
        await patch("crew", row, {
          skills: [...(row.data.skills ?? []), ...newSkills],
          achievements: [...(row.data.achievements ?? []), ...newAchievements],
        }).catch((error) => {
          throw error.status === 403 ? new HttpError(403, `You can't record what ${name} learned: only its author or an admin edits a crew member`) : error;
        });
      }
      applied[name] = { skills: newSkills.map(itemName), achievements: newAchievements.map(itemName) };
    }
    return applied;
  }

  /** Creates the new people of an album form, each with the face it uploaded first. */
  async function addNewPeople(people) {
    const created = [];
    for (const person of people ?? []) {
      const name = String(person.name ?? "").trim();
      if (!name || (await crewByName(name))) continue;
      await addClimber({ ...person, name, face: person.temp_image_path ? (tempFaces.get(name) ?? null) : null });
      tempFaces.delete(name);
      created.push(name);
    }
    return created;
  }

  /** Makes sure a location row exists for an album location (_ensure_location). */
  async function ensureLocation(name) {
    if (!name || (await locationByName(name))) return;
    await add("locations", { name: validateName(name), description: "", approach: "", latitude: null, longitude: null, attributes: {} }, await rowId("location", name)).catch((error) => {
      if (error.status !== 409) throw error;
    });
  }

  // ── Routes ────────────────────────────────────────────────────────────────

  const routes = {
    // Auth (routes/auth.py). kitshn Access signs people in, so API tokens are not part of the demo.
    "GET /api/auth/user": () => authUser().then((answer) => ok(answer)),
    "GET /api/auth/status": async () => {
      const { user } = await authUser();
      return ok({ authenticated: user !== null, user_email: user?.email || null });
    },
    "GET /api/auth/tokens": async () => (await requireUser(), ok([])),
    "POST /api/auth/token/create": async () => {
      await requireUser();
      throw new HttpError(400, "The demo signs you in with kitshn, so it has no API tokens. Call the site's /_kitshn/ routes instead.");
    },
    "DELETE /api/auth/tokens/:id": async () => {
      await requireUser();
      throw new HttpError(404, "Token not found");
    },
    "GET /api/auth/permissions": async () => {
      const user = await requireUser();
      return ok({ permissions: user.permissions, descriptions: PERMISSION_DESCRIPTIONS });
    },

    // Crew (routes/crew.py)
    "GET /api/crew": async () => ok(crewList(await rows("crew"), await rows("albums"), now())),
    "POST /api/crew/calculate-new": async () => {
      await requireAdmin();
      const fresh = crewList(await rows("crew"), await rows("albums"), now()).filter((c) => c.is_new).map((c) => c.name);
      return ok({ success: true, message: `${fresh.length} new climbers`, new_climbers: fresh });
    },
    "POST /api/crew/submit": async ({ body }) => {
      await requireMember();
      const name = validateName(body?.get?.("name"));
      if (await crewByName(name)) throw new HttpError(409, `A crew member named '${name}' already exists`);
      const image = fileOf(body, "image");
      const face = image ? await uploadFace(image) : null;
      await addClimber({ name, location: formJson(body, "location"), skills: formJson(body, "skills"), achievements: formJson(body, "achievements"), face });
      return ok({ success: true, message: "Crew member added successfully!", crew_name: name });
    },
    "POST /api/crew/edit": async ({ body }) => {
      await requireMember();
      const original = validateName(body?.get?.("original_name"));
      const name = validateName(body?.get?.("name"));
      const row = await crewByName(original);
      if (!row) throw new HttpError(404, `Crew member '${original}' not found`);
      const renamed = original !== name;
      if (renamed && (await crewByName(name))) throw new HttpError(409, `A crew member named '${name}' already exists. Please choose a different name.`);
      const achievements = cleanItems(formJson(body, "achievements"), "Achievement");
      const change = {
        name,
        homeLocations: formJson(body, "location"),
        skills: replaceItems(row.data.skills, cleanItems(formJson(body, "skills"), "Skill")),
        // The edit form of static/js/pages/crew.js always sends no achievements ("for now"); keep the ones it cannot show.
        ...(achievements.length ? { achievements: replaceItems(row.data.achievements, achievements) } : {}),
      };
      const image = fileOf(body, "image");
      const face = image ? await uploadFace(image) : null;
      if (face) Object.assign(change, { imageUrl: face.url, uploadId: face.id });
      await patch("crew", row, change).catch(async (error) => {
        if (face) await deleteUpload(face.id);
        throw error;
      });
      if (face) await deleteUpload(row.data.uploadId);
      let message = `Crew member '${name}' updated successfully!`;
      if (face) message += " New image uploaded.";
      if (renamed) {
        message += ` Name changed from '${original}'.`;
        const refused = await patchEach("albums", await rows("albums"), (album) =>
          album.data.crew?.includes(original) ? { crew: album.data.crew.map((each) => (each === original ? name : each)) } : null,
        );
        if (refused) message += ` ${refused} album(s) of other members still list '${original}'.`;
      }
      return ok({ success: true, message, crew_name: name, name_changed: renamed, image_updated: face !== null, previous_name: renamed ? original : null });
    },
    "POST /api/crew/add-skills": ({ body }) => addItems("skills", body),
    "POST /api/crew/add-achievements": ({ body }) => addItems("achievements", body),
    "DELETE /api/crew/delete": async ({ query }) => {
      await requireMember();
      const name = validateName(query.get("crew_name") ?? "");
      const row = await crewByName(name);
      if (!row) throw new HttpError(404, "Crew member not found");
      await remove("crew", row.id);
      await deleteUpload(row.data.uploadId);
      await patchEach("albums", await rows("albums"), (album) => (album.data.crew?.includes(name) ? { crew: album.data.crew.filter((each) => each !== name) } : null));
      return ok({ success: true, message: `Crew member '${name}' deleted successfully!`, crew_name: name });
    },
    "POST /api/upload-face": async ({ body }) => {
      await requireMember();
      const file = fileOf(body, "file");
      if (!file) throw new HttpError(400, "No file provided");
      if (!String(file.type).startsWith("image/")) throw new HttpError(400, "Please upload a valid image file");
      const name = validateName(body.get("person_name") ?? "");
      const old = tempFaces.get(name);
      tempFaces.set(name, await uploadFace(file));
      if (old) await deleteUpload(old.id);
      return ok({ success: true, message: "Image uploaded successfully", temp_path: `/images/temp/${name}`, person_name: name });
    },

    // Albums (routes/albums.py, /get-meta of main.py)
    "GET /api/albums/enriched": async () => ok(enrichedAlbums(await rows("albums"), await rows("crew"), now()), 200),
    "GET /get-meta": async ({ query }) => {
      const meta = await fetchMeta(query.get("url") ?? "");
      return ok({ title: meta.title, description: meta.description, imageUrl: meta.imageUrl, url: meta.url, date: meta.date });
    },
    "GET /api/albums/validate-url": async ({ query }) => {
      let url;
      try {
        url = validateAlbumUrl(query.get("url") ?? "");
      } catch (error) {
        return ok({ valid: false, error: error.message });
      }
      const existing = await albumByUrl(url);
      if (existing) return ok({ valid: true, exists: true, title: existing.data.title ?? "" });
      try {
        const meta = await fetchMeta(url);
        return ok({ valid: true, exists: false, title: meta.title ?? "", description: meta.description ?? "", imageUrl: meta.imageUrl ?? "" });
      } catch {
        return ok({ valid: true, exists: false, title: null, error: "Could not fetch album metadata" });
      }
    },
    "POST /api/albums/submit": async ({ body }) => {
      await requireMember();
      const url = validateAlbumUrl(body?.url);
      if (await albumByUrl(url)) throw new HttpError(409, "Album already exists");
      const crew = (body.crew ?? []).map(validateName);
      const newNames = new Set((body.new_people ?? []).map((p) => String(p.name ?? "").trim()));
      for (const name of crew) if (!newNames.has(name) && !(await crewByName(name))) throw new HttpError(400, `Crew member '${name}' does not exist`);
      const meta = await fetchMeta(url);
      const created = await addNewPeople((body.new_people ?? []).filter((p) => crew.includes(p.name)));
      const location = String(body.location ?? "").trim() || null;
      await ensureLocation(location);
      const data = {
        url,
        title: meta.title ?? "",
        description: meta.description ?? "",
        date: meta.date ?? "",
        dateIso: meta.dateIso ?? parseAlbumDate(meta.date ?? "", new Date(now())),
        imageUrl: meta.imageUrl ?? "",
        location,
        crew,
      };
      await add("albums", data, await rowId("album", url));
      const learned = await applyLearned(url, body.learned, crew, newNames);
      report({ type: "album_created", title: data.title || "New Album", url, imageUrl: data.imageUrl, crew });
      return ok({ success: true, message: `Album '${data.title || "Unknown"}' added successfully!`, album_url: url, crew, created_climbers: created, learned });
    },
    "POST /api/albums/edit-crew": async ({ body }) => {
      await requireMember();
      const url = validateAlbumUrl(body?.album_url);
      if (!body.crew?.length) throw new HttpError(400, "At least one crew member is required");
      const crew = [...new Set(body.crew.map(validateName))];
      const row = await albumByUrl(url);
      if (!row) throw new HttpError(404, "Album not found");
      const newNames = new Set((body.new_people ?? []).map((p) => String(p.name ?? "").trim()));
      const created = await addNewPeople(body.new_people);
      for (const name of crew) if (!(await crewByName(name))) throw new HttpError(400, `Crew member '${name}' does not exist`);
      await patch("albums", row, { crew });
      const learned = await applyLearned(url, body.learned, crew, newNames);
      return ok({ success: true, message: "Album crew updated successfully!", album_url: url, crew, created_climbers: created, learned });
    },
    "POST /api/albums/edit-metadata": async ({ body }) => {
      await requireMember();
      const url = validateAlbumUrl(body?.album_url);
      const row = await albumByUrl(url);
      if (!row) throw new HttpError(404, "Album not found");
      const change = {};
      for (const key of ["title", "description"]) if (body[key] != null) change[key] = String(body[key]);
      if (body.date != null) Object.assign(change, { date: String(body.date), dateIso: parseAlbumDate(String(body.date), new Date(row.createdAt)) });
      if (body.location != null) {
        // A merge patch removes a key that it sets to null, so a cleared location is "".
        change.location = String(body.location).trim();
        await ensureLocation(change.location);
      }
      await patch("albums", row, change);
      return ok({ success: true, message: "Album metadata updated successfully!", album_url: url });
    },
    "DELETE /api/albums/delete": async ({ query }) => {
      await requireMember();
      const url = validateAlbumUrl(query.get("album_url") ?? "");
      const row = await albumByUrl(url);
      if (!row) throw new HttpError(404, "Album not found");
      await remove("albums", row.id);
      return ok({ success: true, message: `Album '${row.data.title || "Unknown Album"}' deleted successfully!`, album_url: url });
    },

    // Skills, achievements, locations and their attributes (routes/management.py)
    "GET /api/skills": async () => ok(catalogOf("skills", await catalog(), await rows("crew"), [])),
    "POST /api/skills": ({ body }) => addCatalog("skills", "Skill", body),
    "DELETE /api/skills/:name": ({ params }) => deleteCatalog("skills", "Skill", params.name),
    "GET /api/achievements": async () => ok(catalogOf("achievements", await catalog(), await rows("crew"), [])),
    "POST /api/achievements": ({ body }) => addCatalog("achievements", "Achievement", body),
    "DELETE /api/achievements/:name": ({ params }) => deleteCatalog("achievements", "Achievement", params.name),
    "GET /api/location-attributes": async () => ok(catalogOf("attributes", await catalog(), [], await rows("locations"))),
    "POST /api/location-attributes": async ({ body }) => {
      await requireAdmin();
      const name = String(body?.name ?? "").trim();
      if (!name) throw new HttpError(400, "Attribute name is required");
      await addToCatalog("attributes", name);
      return ok({ success: true, message: `Attribute '${name}' added successfully` });
    },
    "DELETE /api/location-attributes/:name": async ({ params }) => {
      await requireAdmin();
      const key = params.name.trim();
      if (!key) throw new HttpError(400, "Invalid attribute name");
      await patchEach("locations", await rows("locations"), (row) => (key in (row.data.attributes ?? {}) ? { attributes: { [key]: null } } : null));
      await removeFromCatalog("attributes", key);
      return ok({ success: true, message: `Attribute '${key}' deleted successfully` });
    },
    "GET /api/locations": async () => ok(locationsList(await rows("locations"), await rows("albums"))),
    "POST /api/locations": async ({ body }) => {
      await requireUser();
      const name = String(body?.name ?? "").trim();
      if (!name) throw new HttpError(400, "Location name is required");
      validateName(name);
      const existing = await locationByName(name);
      const fields = locationFields(body);
      if (existing) await patch("locations", existing, fields);
      else await add("locations", { name, description: "", approach: "", latitude: null, longitude: null, attributes: {}, ...fields }, await rowId("location", name));
      return ok({ success: true, name });
    },
    "PUT /api/locations": async ({ query, body }) => {
      await requireUser();
      const name = query.get("name") ?? "";
      const row = await editableLocation(name);
      const newName = String(body?.new_name ?? "").trim();
      const fields = locationFields({ ...body, description: body?.description || null, approach: body?.approach || null });
      if (newName && newName !== name) {
        validateName(newName);
        if (await locationByName(newName)) throw new HttpError(400, `Location already exists: ${newName}`);
        await patch("locations", row, { ...fields, name: newName });
        await patchEach("albums", await rows("albums"), (album) => (album.data.location === name ? { location: newName } : null));
        await patchEach("crew", await rows("crew"), (person) =>
          person.data.homeLocations?.includes(name) ? { homeLocations: person.data.homeLocations.map((each) => (each === name ? newName : each)) } : null,
        );
        return ok({ success: true, name: newName });
      }
      if (Object.keys(fields).length) await patch("locations", row, fields);
      return ok({ success: true, name });
    },
    "PUT /api/locations/attributes": async ({ query, body }) => {
      await requireUser();
      const name = query.get("name") ?? "";
      const row = await editableLocation(name);
      const wanted = attributeObject(body?.attributes);
      const removed = Object.fromEntries(Object.keys(row.data.attributes ?? {}).filter((key) => !(key in wanted)).map((key) => [key, null]));
      await patch("locations", row, { attributes: { ...removed, ...wanted } });
      return ok({ success: true, name, attributes: body?.attributes ?? [] });
    },
    "POST /api/locations/claim": async ({ body }) => {
      await requireMember();
      const name = String(body?.name ?? "").trim();
      if (!name) throw new HttpError(400, "Location name is required");
      if (!locationsList(await rows("locations"), await rows("albums")).some((loc) => loc.name === name)) throw new HttpError(404, "Location not found");
      if (!(await locationByName(name))) await ensureLocation(name);
      else throw new HttpError(403, "In the demo the member who added a location owns it; an admin edits every location.");
      return ok({ success: true, name });
    },
    "DELETE /api/locations": async ({ query }) => {
      await requireUser();
      const name = query.get("name") ?? "";
      const listed = locationsList(await rows("locations"), await rows("albums")).some((loc) => loc.name === name);
      if (!listed) throw new HttpError(404, "Location not found");
      const forceClear = query.get("force_clear") === "true";
      const target = query.get("reassign_to") ? validateName(query.get("reassign_to")) : null;
      const albums = (await rows("albums")).filter((album) => album.data.location === name);
      if (albums.length && !forceClear && !target)
        throw new HttpError(409, { message: "Location has dependent albums. Choose force_clear or reassign_to.", blocked_by_albums: albums.length });
      const row = await locationByName(name);
      if (row) await remove("locations", row.id);
      if (target) await ensureLocation(target);
      await patchEach("albums", albums, () => ({ location: target ?? "" }));
      return ok({ success: true, message: "Location deleted successfully", name, affected_albums: albums.length, reassigned_to: target });
    },

    // Memes (routes/memes.py)
    "GET /api/memes": async () => ok(memesList(await rows("memes"))),
    "POST /api/memes/submit": async ({ body }) => {
      const user = await requireMember();
      const image = fileOf(body, "image");
      if (!image) throw new HttpError(400, "Image is required");
      let upload;
      try {
        upload = await kitshn.upload(image);
      } catch (error) {
        throw httpErrorOf(error);
      }
      const row = await add("memes", { imageUrl: upload.url, uploadId: upload.id, creator: user.name }, `meme-${crypto.randomUUID()}`).catch(async (error) => {
        await deleteUpload(upload.id);
        throw error;
      });
      report({ type: "meme_uploaded", memeId: row.id });
      return ok({ success: true, message: "Meme submitted successfully", meme_id: row.id });
    },
    "DELETE /api/memes/:id": async ({ params }) => {
      await requireUser();
      const row = (await rows("memes")).find((each) => each.id === params.id);
      if (!row) throw new HttpError(404, "Meme not found");
      await remove("memes", row.id);
      await deleteUpload(row.data.uploadId);
      return ok({ success: true, message: "Meme deleted successfully" });
    },

    // User preferences (routes/users.py): a personal key of each member; a reader keeps them in this browser.
    "GET /api/user/preferences": async () => {
      const user = await requireUser();
      return ok({ preferences: await preferences(user), user_id: user.id });
    },
    "GET /api/user/preferences/:key": async ({ params }) => {
      const user = await requireUser();
      const value = (await preferences(user))[params.key] ?? null;
      return ok({ preference_key: params.key, preference_value: value, exists: value !== null });
    },
    "POST /api/user/preferences/:key": async ({ params, body }) => {
      const user = await requireUser();
      if (body?.value == null) throw new HttpError(400, "Preference value is required");
      await savePreference(user, params.key, body.value);
      return ok({ success: true, message: `Preference '${params.key}' saved successfully`, preference_key: params.key, preference_value: body.value });
    },
    "DELETE /api/user/preferences/:key": async ({ params }) => {
      const user = await requireUser();
      const existed = params.key in (await preferences(user));
      await savePreference(user, params.key, null);
      return ok({ success: existed, message: `Preference '${params.key}' ${existed ? "deleted" : "not found"}`, preference_key: params.key });
    },

    // Admin (routes/admin.py)
    "GET /api/admin/stats": async () => {
      await requireAdmin();
      const people = await peopleOf();
      const { albums, crew, locations } = await all();
      return ok({
        users: { total: people.length, admins: people.filter((p) => p.role === "admin").length, regular: people.filter((p) => p.role === "user").length, pending: 0 },
        resources: {
          albums: { total: albums.length, unowned: albums.filter((r) => !r.createdBy).length },
          crew_members: { total: crew.length, unowned: crew.filter((r) => !r.createdBy).length },
          locations: { total: locations.length, unowned: locations.filter((r) => !r.createdBy).length },
        },
      });
    },
    "GET /api/admin/users": async () => {
      await requireAdmin();
      return ok(await peopleOf());
    },
    "POST /api/admin/users/:id/role": async () => {
      await requireAdmin();
      throw new HttpError(400, "In the demo a role is a Wire to the site on the kitshn map: use for members, control for admins.");
    },
    "GET /api/admin/resources/all": async () => {
      await requireAdmin();
      const resources = await resourcesOf();
      return ok({
        resources,
        total: resources.length,
        albums: resources.filter((r) => r.type === "album").length,
        crew_members: resources.filter((r) => r.type === "crew_member").length,
        locations: resources.filter((r) => r.type === "location").length,
      });
    },
    "GET /api/admin/resources/unowned": async () => {
      await requireAdmin();
      const unowned = (await resourcesOf()).filter((r) => r.owners.length === 0);
      return ok({ resources: unowned, total: unowned.length });
    },
    "POST /api/admin/resources/assign": ownersRefused,
    "POST /api/admin/resources/remove-owner": ownersRefused,
    "POST /api/admin/migrate-resources": async () => {
      await requireAdmin();
      return ok({ success: true, message: "Every row of the demo already has an owner: the member who added it.", migrated: 0 });
    },
    "POST /api/admin/refresh-metadata": async () => {
      await requireAdmin();
      let updated = 0;
      let errors = 0;
      for (const row of await rows("albums")) {
        try {
          const meta = await fetchMeta(row.data.url);
          const fresh = { title: meta.title, description: meta.description, imageUrl: meta.imageUrl, date: meta.date, dateIso: meta.dateIso ?? null };
          if (Object.entries(fresh).every(([key, value]) => row.data[key] === value)) continue;
          await patch("albums", row, fresh);
          updated += 1;
        } catch {
          errors += 1;
        }
      }
      return ok({ success: true, message: "Album metadata refresh completed", refreshed_albums: updated, updated, errors });
    },
    "GET /api/admin/export": async () => {
      await requireAdmin();
      const name = `climbing-demo-${new Date(now()).toISOString().slice(0, 10)}.json`;
      return ok(exportOf(await all()), 200, { "content-disposition": `attachment; filename="${name}"` });
    },
    "GET /api/admin/users/:id/notifications": async ({ params }) => {
      await requireAdmin();
      return ok({ user_id: params.id, devices: [], count: 0, message: "The demo Worker keeps devices by endpoint, not by member." });
    },
    "PUT /api/admin/users/:id/notifications/:device": async () => {
      await requireAdmin();
      throw new HttpError(400, "Each device sets its own notifications in the demo.");
    },
    "POST /api/admin/notifications/upload-image": async ({ body }) => {
      await requireAdmin();
      const file = fileOf(body, "file") ?? fileOf(body, "image");
      if (!file) throw new HttpError(400, "No file provided");
      let upload;
      try {
        upload = await kitshn.upload(file);
      } catch (error) {
        throw httpErrorOf(error);
      }
      return ok({ success: true, image_url: upload.url, filename: upload.filename ?? file.name });
    },
    "GET /api/admin/notifications/images": async () => (await requireAdmin(), ok({ images: [] })),
    "POST /api/admin/notifications/system": ({ body }) => broadcast(body),
    "POST /api/notifications/admin/broadcast": ({ body }) => broadcast(body),

    // Notifications of this device (routes/notifications.py) over the push hook of the demo Worker
    "GET /api/notifications/vapid-public-key": async () => {
      const answer = await worker("push", { action: "key" });
      if (!answer?.ok) throw new HttpError(503, answer?.error ?? "Push notifications are not configured.");
      return ok({ publicKey: answer.publicKey });
    },
    "POST /api/notifications/subscribe": async ({ body, headers }) => {
      const deviceId = headers.get("x-device-id") || body?.deviceInfo?.deviceId;
      if (!deviceId || !body?.subscription?.endpoint) throw new HttpError(400, "A subscription and a device id are required");
      const device = devices()[deviceId];
      const preferences = device?.preferences ?? Object.fromEntries(NOTIFICATION_TYPES.map((type) => [type, true]));
      const answer = await worker("push", { action: "subscribe", subscription: body.subscription, deviceId, preferences });
      if (!answer?.ok) throw new HttpError(400, answer?.error ?? "Could not subscribe");
      const info = body.deviceInfo ?? {};
      saveDevice(deviceId, {
        endpoint: body.subscription.endpoint,
        subscription: body.subscription,
        browser_name: info.browserName ?? "unknown",
        platform: info.platform ?? "unknown",
        created_at: device?.created_at ?? new Date(now()).toISOString(),
        preferences,
      });
      return ok({ success: true, subscription_id: deviceId, device_id: `${deviceId.slice(0, 15)}...`, message: `Successfully subscribed device to notifications (${info.browserName ?? "browser"})` });
    },
    "GET /api/notifications/subscriptions": async ({ headers }) => {
      const deviceId = headers.get("x-device-id");
      if (!deviceId) return ok({ subscription: null, message: "No device ID provided" });
      const device = await liveDevice(deviceId);
      if (!device) return ok({ subscription: null, message: "No subscription found for this device" });
      return ok({ subscription: deviceView(deviceId, device), message: "Device subscription found" });
    },
    "GET /api/notifications/devices": async () => {
      const user = await requireUser();
      const list = [];
      for (const [id, device] of Object.entries(devices())) if (await liveDevice(id)) list.push(deviceView(id, device));
      return ok({ devices: list, count: list.length, user_id: user.id });
    },
    "GET /api/notifications/devices/:id/preferences": async ({ params }) => {
      const device = devices()[params.id];
      if (!device) throw new HttpError(404, "Device not found");
      return ok({ device_id: `${params.id.slice(0, 15)}...`, preferences: device.preferences, device_info: { browser_name: device.browser_name, platform: device.platform, created_at: device.created_at } });
    },
    "PUT /api/notifications/devices/:id/preferences": async ({ params, body }) => {
      const device = devices()[params.id];
      if (!device) throw new HttpError(404, "Device not found");
      const preferences = Object.fromEntries(NOTIFICATION_TYPES.map((type) => [type, body?.[type] ?? device.preferences?.[type] ?? true]));
      const answer = await worker("push", { action: "subscribe", subscription: device.subscription, deviceId: params.id, preferences });
      if (!answer?.ok) throw new HttpError(400, answer?.error ?? "Could not save the preferences");
      saveDevice(params.id, { ...device, preferences });
      return ok({ success: true, message: "Notification preferences updated successfully", device_id: `${params.id.slice(0, 15)}...`, preferences });
    },
    "DELETE /api/notifications/devices/:id": async ({ params }) => {
      const device = devices()[params.id];
      if (!device) throw new HttpError(404, "Device subscription not found");
      await worker("push", { action: "unsubscribe", endpoint: device.endpoint });
      saveDevice(params.id, null);
      return ok({ success: true, message: `Successfully removed device subscription (${device.browser_name})`, device_id: `${params.id.slice(0, 15)}...` });
    },
    "GET /api/notifications/health": async () => {
      const count = Object.keys(devices()).length;
      return ok({ status: "healthy", total_subscriptions: count, healthy_subscriptions: count, stale_subscriptions: 0 });
    },
    "POST /api/notifications/test-subscription": async ({ body }) => {
      const answer = await worker("push", { action: "status", endpoint: body?.endpoint ?? "" });
      return ok({ valid: Boolean(answer?.ok && answer.subscribed), message: answer?.subscribed ? "Subscription is valid" : "Subscription not found" });
    },
    "POST /api/notifications/test": async ({ body }) => {
      // The Worker pushes only club events and announcements; a test shows the notification on this device directly.
      const shown = await env.push?.showNotification?.(body ?? {});
      if (!shown) throw new HttpError(400, "Turn on notifications on this device first.");
      return ok({ success: true, message: "Test notification sent", devices: 1 });
    },
    "POST /api/notifications/validate-subscriptions": async () => ok({ success: true, message: "Validation started", total: Object.keys(devices()).length }),
    "GET /api/notifications/admin/stats": async () => {
      await requireAdmin();
      const list = Object.values(devices());
      const byBrowser = {};
      for (const device of list) byBrowser[device.browser_name] = (byBrowser[device.browser_name] ?? 0) + 1;
      const byPlatform = {};
      for (const device of list) byPlatform[device.platform] = (byPlatform[device.platform] ?? 0) + 1;
      // The demo Worker keeps devices by endpoint and counts no sends, so the page shows the devices of this browser.
      return ok({
        device_subscriptions: { total: list.length, healthy: list.length, stale: 0, by_browser: byBrowser, by_platform: byPlatform },
        user_stats: { users_with_notifications: list.length ? 1 : 0, avg_devices_per_user: list.length, anonymous_subscriptions: 0 },
        browser_distribution: byBrowser,
        vapid_configured: true,
        generated_at: now() / 1000,
      });
    },
    "GET /api/notifications/admin/reliability": async ({ query }) => {
      await requireAdmin();
      // No send is counted; 100 rather than the club app's null, which static/js/pages/admin.js cannot format.
      return ok({ period_days: Number(query.get("days") ?? 7), total_attempts: 0, successful_sends: 0, failed_sends: 0, cleaned_subscriptions: 0, reliability_percentage: 100, daily_breakdown: [] });
    },

    // Utilities (routes/utilities.py)
    "GET /api/level-calculator": async () =>
      ok({
        formula: { skills: "skills", climbs: "floor(climbs / 5)", achievements: "achievements", locations: "locations", total: "skills_level + climbs_level + achievements_level + locations_level + 1" },
        description: "Level calculation based on skills, climbs, achievements, and locations",
        min_level: 1,
        skill_divisor: 1,
        climb_divisor: 5,
        achievement_multiplier: 1,
        location_multiplier: 1,
      }),
    "GET /api/health": async () => ok({ status: "healthy", revision: "demo" }),
  };

  // ── Route helpers ─────────────────────────────────────────────────────────

  async function addItems(kind, body) {
    await requireMember();
    const name = String(body?.crew_name ?? "").trim();
    const wanted = body?.[kind] ?? [];
    if (!name) throw new HttpError(400, "Crew name is required");
    if (!wanted.length) throw new HttpError(400, `At least one ${kind === "skills" ? "skill" : "achievement"} is required`);
    const row = await crewByName(name);
    if (!row) throw new HttpError(404, "Crew member not found");
    const added = learnedItems(row.data[kind], cleanItems(wanted, kind === "skills" ? "Skill" : "Achievement"), null);
    if (added.length) await patch("crew", row, { [kind]: [...(row.data[kind] ?? []), ...added] });
    const label = kind === "skills" ? "Skills" : "Achievements";
    return ok({ success: true, message: `${label} added to ${name} successfully!`, crew_name: name, [`added_${kind}`]: added.map(itemName) });
  }

  async function addToCatalog(kind, name) {
    const current = await catalog();
    if ((current[kind] ?? []).includes(name)) return;
    await patchState({ catalog: { [kind]: [...(current[kind] ?? []), name] } });
  }

  async function removeFromCatalog(kind, name) {
    const current = await catalog();
    if (!(current[kind] ?? []).includes(name)) return;
    await patchState({ catalog: { [kind]: current[kind].filter((each) => each !== name) } });
  }

  async function addCatalog(kind, label, body) {
    await requireAdmin();
    const name = String(body?.name ?? "").trim();
    if (!name) throw new HttpError(400, `${label} name cannot be empty`);
    if (name.length > 100) throw new HttpError(400, `${label} name must be 100 characters or fewer`);
    await addToCatalog(kind, name);
    return ok({ success: true, message: `${label} '${name}' added successfully` });
  }

  /** delete_catalog_item of store.py: the item leaves the catalog and every climber. */
  async function deleteCatalog(kind, label, name) {
    await requireAdmin();
    await patchEach("crew", await rows("crew"), (row) =>
      (row.data[kind] ?? []).some((item) => itemName(item) === name) ? { [kind]: row.data[kind].filter((item) => itemName(item) !== name) } : null,
    );
    await removeFromCatalog(kind, name);
    return ok({ success: true, message: `${label} '${name}' deleted successfully` });
  }

  /** A location row that the caller may change; an album location with no row of its own gets one first. */
  async function editableLocation(name) {
    let row = await locationByName(name);
    if (!row) {
      if (!locationsList([], await rows("albums")).some((loc) => loc.name === name)) throw new HttpError(404, "Location not found");
      await ensureLocation(name);
      row = await locationByName(name);
    }
    return row;
  }

  async function ownersRefused() {
    await requireAdmin();
    throw new HttpError(400, "In the demo the member who added a row owns it; admins (control on the site) edit every row.");
  }

  async function broadcast(body) {
    await requireAdmin();
    const title = String(body?.title ?? "").trim();
    const text = String(body?.body ?? "").trim();
    if (!title || !text) throw new HttpError(400, "A title and a message are required");
    try {
      await kitshn.hook("broadcast", { title, body: text });
    } catch (error) {
      throw new HttpError(error.status === 404 ? 503 : (error.status ?? 502), error.status === 404 ? "The demo API is not connected yet (demo/README.md)." : error.message);
    }
    const count = Object.keys(devices()).length;
    return ok({ success: true, message: "Announcement queued for every device", devices_notified: count, recipients: count, total_devices: count, filtered_by_preferences: 0 });
  }

  /** The people of the club: who wrote their name into the state's `people`, the caller, and every row author. */
  async function peopleOf() {
    const [{ user }, known, { albums, crew, memes, locations }] = await Promise.all([authUser(), readState("people"), all()]);
    const ids = new Set([...Object.keys(known), ...(user ? [user.id] : [])]);
    for (const row of [...albums, ...crew, ...memes, ...locations]) if (row.createdBy) ids.add(row.createdBy);
    return [...ids].map((id) => {
      const role = id === user?.id ? user.role : "user";
      const count = (list) => list.filter((row) => row.createdBy === id).length;
      const name = id === user?.id ? user.name : (known[id]?.name ?? "Club member");
      return {
        id,
        email: name.includes("@") ? name : "",
        name,
        picture: `/api/profile-picture/${encodeURIComponent(id)}`,
        role,
        created_at: known[id]?.lastSeen ?? null,
        last_login: known[id]?.lastSeen ?? null,
        albums_created: count(albums),
        crew_members_created: count(crew),
        memes_created: count(memes),
        owned_albums: count(albums),
        owned_crew_members: count(crew),
        permissions: permissionsOf(role),
      };
    });
  }

  async function resourcesOf() {
    const [people, { albums, crew, locations }] = await Promise.all([peopleOf(), all()]);
    const byId = new Map(people.map((person) => [person.id, person]));
    const owners = (row) => (row.createdBy ? [byId.get(row.createdBy)].filter(Boolean).map(({ id, name, email, picture }) => ({ id, name, email, picture })) : []);
    const levels = new Map(crewList(crew, albums, now()).map((climber) => [climber.name, climber.level]));
    const created = (row) => new Date(row.createdAt).toISOString();
    return [
      ...albums.map((row) => ({ type: "album", id: row.data.url, title: row.data.title || "Unknown Album", url: row.data.url, created_at: created(row), owners: owners(row) })),
      ...crew.map((row) => ({ type: "crew_member", id: row.data.name, name: row.data.name, level: levels.get(row.data.name) ?? 1, created_at: created(row), owners: owners(row) })),
      ...locations.map((row) => ({ type: "location", id: row.data.name, name: row.data.name, created_at: created(row), owners: owners(row) })),
    ].sort((a, b) => (a.created_at < b.created_at ? 1 : a.created_at > b.created_at ? -1 : 0));
  }

  /**
   * The personal key `preferences`. A missing key answers 404, which the browser logs as an error, so the first read
   * of a device is an empty patch: it creates the key or answers the one that another device wrote.
   */
  async function preferences(user) {
    if (user.role === "pending") return readLocal(`demo_preferences_${user.id}`);
    const key = kitshn.kv("preferences", { scope: "me" });
    const flag = `demo_preferences_key_${user.id}`;
    try {
      if (env.storage?.getItem(flag)) return (await key.get()).value ?? {};
      const entry = await key.patch({});
      env.storage?.setItem(flag, "1");
      return entry?.value ?? {};
    } catch {
      return {};
    }
  }

  async function savePreference(user, key, value) {
    if (user.role === "pending") {
      const local = readLocal(`demo_preferences_${user.id}`);
      if (value === null) delete local[key];
      else local[key] = value;
      env.storage?.setItem(`demo_preferences_${user.id}`, JSON.stringify(local));
      return;
    }
    try {
      await kitshn.kv("preferences", { scope: "me" }).patch({ [key]: value });
    } catch (error) {
      throw httpErrorOf(error);
    }
  }

  function readLocal(key) {
    try {
      return JSON.parse(env.storage?.getItem(key) ?? "{}") ?? {};
    } catch {
      return {};
    }
  }

  const devices = () => readLocal("demo_push_devices_v1");
  function saveDevice(id, device) {
    const list = devices();
    if (device) list[id] = device;
    else delete list[id];
    env.storage?.setItem("demo_push_devices_v1", JSON.stringify(list));
  }

  /** The device of this browser while its push subscription is still the one it registered. */
  async function liveDevice(id) {
    const device = devices()[id];
    if (!device) return null;
    const current = await env.push?.subscription?.().catch(() => null);
    if (current && current.endpoint !== device.endpoint) return null;
    return device;
  }

  const deviceView = (id, device) => ({
    subscription_id: id,
    device_id: `${id.slice(0, 15)}...`,
    full_device_id: id,
    created_at: device.created_at,
    last_used: device.created_at,
    browser_name: device.browser_name,
    platform: device.platform,
    endpoint_domain: device.endpoint ? new URL(device.endpoint).host : "unknown",
    is_active: true,
    user_associated: true,
    needs_user_association: false,
    notification_preferences: device.preferences,
  });

  // ── Dispatch ──────────────────────────────────────────────────────────────

  const table = Object.entries(routes).map(([key, run]) => {
    const [method, path] = key.split(" ");
    return { method, parts: path.split("/"), run };
  });

  function match(method, pathname) {
    const parts = pathname.replace(/\/+$/, "").split("/");
    for (const route of table) {
      if (route.method !== method || route.parts.length !== parts.length) continue;
      const params = {};
      if (route.parts.every((part, i) => (part.startsWith(":") ? ((params[part.slice(1)] = safeDecode(parts[i])), true) : part === parts[i]))) return { run: route.run, params };
    }
    return null;
  }

  /** Answers one request: `{ status, body, headers }`, with FastAPI's `{ detail }` for an error. */
  async function handle({ method, url, headers, body }) {
    const found = match(method, url.pathname);
    if (!found) return ok({ detail: "Not Found" }, 404);
    try {
      return await found.run({ params: found.params, query: url.searchParams, headers, body });
    } catch (error) {
      const http = error instanceof HttpError ? error : httpErrorOf(error);
      if (http.status >= 500) console.warn(`${method} ${url.pathname}:`, error);
      return ok({ detail: http.detail }, http.status);
    }
  }

  return { handle, me, rows };
}

const safeDecode = (text) => {
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
};

/** A KitshnError of the SDK (status, message) as the HttpError of the route; a refused row write reads as FastAPI's 403. */
function httpErrorOf(error) {
  if (error instanceof HttpError) return error;
  const status = typeof error?.status === "number" ? error.status : 500;
  if (status === 403 && error.code !== "csrf") return new HttpError(403, "Only the member who added this, or an admin, can change it.");
  if (status === 401) return new HttpError(401, "Authentication required");
  return new HttpError(status, error?.message || "Request failed");
}
