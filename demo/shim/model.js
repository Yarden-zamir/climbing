// The rules of the club app (store.py, dates.py, permissions.py) over the rows of the demo site. Pure functions with no
// DOM and no network, so demo/test runs them in Node. demo/shim/api.js turns them into the JSON of each FastAPI route.
//
// The rows (collections of demo/site.recipe.ts):
//   albums     { url, title, description, date, dateIso, imageUrl, location, crew: string[] }
//   crew       { name, homeLocations, skills, achievements, tags, imageUrl, uploadId }; a skill or achievement is a
//              string or { name, learnedIn } (learnedIn: the album url where it was learned)
//   memes      { imageUrl, uploadId, creator, importedFrom? }
//   locations  { name, description, approach, latitude, longitude, attributes: { key: value }, customMarkers? }

/** NEW_CLIMBER_WINDOW_DAYS of dates.py. */
export const NEW_CLIMBER_WINDOW_DAYS = 14;
const CLIMBS_PER_LEVEL = 5;
const DAY_MS = 24 * 60 * 60 * 1000;
/** NAME_PATTERN of store.py. */
const NAME_PATTERN = /^[a-zA-Z0-9\s\-_'.()]+$/;
/** The album URL check of validation.py. */
const ALBUM_URL_PATTERN = /^https:\/\/photos\.app\.goo\.gl\/[a-zA-Z0-9]+$/;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** An error that the shim answers with an HTTP status and FastAPI's `{ detail }`. */
export class HttpError extends Error {
  constructor(status, detail) {
    super(typeof detail === "string" ? detail : (detail?.message ?? `HTTP ${status}`));
    this.status = status;
    this.detail = detail;
  }
}

// ── Validation (store.py, validation.py) ────────────────────────────────────

export function validateName(name) {
  if (typeof name !== "string" || name.trim() === "") throw new HttpError(400, "Name must be a non-empty string");
  const trimmed = name.trim();
  if (trimmed.length > 100) throw new HttpError(400, "Name must be between 1 and 100 characters");
  if (!NAME_PATTERN.test(trimmed)) throw new HttpError(400, "Name contains invalid characters");
  return trimmed;
}

export function validateAlbumUrl(url) {
  if (!url) throw new HttpError(400, "URL is required");
  if (!ALBUM_URL_PATTERN.test(url))
    throw new HttpError(400, "Must be a valid Google Photos album URL (e.g., https://photos.app.goo.gl/...)");
  return url;
}

/** clean_items of store.py: strip, drop duplicates, keep order; an empty item is refused. */
export function cleanItems(items, what) {
  const cleaned = [];
  for (const item of items ?? []) {
    if (typeof item !== "string") throw new HttpError(400, `${what} must be a string: ${JSON.stringify(item)}`);
    const trimmed = item.trim();
    if (trimmed === "") throw new HttpError(400, `${what} cannot be empty`);
    if (!cleaned.includes(trimmed)) cleaned.push(trimmed);
  }
  return cleaned;
}

// ── Levels (store.py) ───────────────────────────────────────────────────────

/** calculate_climber_level of store.py. */
export function levelOf({ skills, achievements, climbs, locations }) {
  const fromClimbs = Math.floor(climbs / CLIMBS_PER_LEVEL);
  return {
    total: 1 + skills + fromClimbs + achievements + locations,
    fromSkills: skills,
    fromClimbs,
    fromAchievements: achievements,
    fromLocations: locations,
  };
}

/** calculate_climbs_to_next_level of store.py. */
export const climbsToNextLevel = (climbs) => (climbs % CLIMBS_PER_LEVEL === 0 ? 0 : CLIMBS_PER_LEVEL - (climbs % CLIMBS_PER_LEVEL));

// ── Dates (dates.py; the same port as demo/worker/src/dates.ts, which test/model.test.js checks against) ───────────

const MONTH_WORDS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const MONTH_NAMES = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];
const isDigits = (text) => text !== "" && [...text].every((c) => c >= "0" && c <= "9");
const words = (text) => text.split(/[\s,]+/).filter((word) => word !== "");

function explicitYear(text) {
  const found = words(text.replaceAll("–", " ").replaceAll("—", " ").replaceAll("-", " ").replaceAll(".", " ")).find(
    (word) => word.length === 4 && word.startsWith("20") && isDigits(word),
  );
  return found === undefined ? null : Number(found);
}

function monthOf(word) {
  const lower = word.toLowerCase();
  const index = MONTH_WORDS.indexOf(lower === "sept" ? "sep" : lower);
  return index !== -1 ? index : MONTH_NAMES.indexOf(lower) === -1 ? null : MONTH_NAMES.indexOf(lower);
}

/** parse_album_date of dates.py: the first day of an album date as `YYYY-MM-DD`, or null. */
export function parseAlbumDate(text, reference = new Date()) {
  let clean = String(text ?? "");
  const camera = clean.indexOf("📸");
  if (camera !== -1) clean = clean.slice(0, camera);
  clean = clean.trim();
  const year = explicitYear(clean);
  for (const separator of ["–", "—", " - "]) {
    const at = clean.indexOf(separator);
    if (at !== -1) {
      clean = clean.slice(0, at).trim();
      break;
    }
  }
  const comma = clean.indexOf(",");
  const weekday = comma === -1 ? "" : clean.slice(0, comma);
  if (weekday !== "" && [...weekday].every((c) => c.toLowerCase() !== c.toUpperCase())) clean = clean.slice(comma + 1);
  const parts = words(clean.replaceAll(".", ""));
  if (parts.length === 2) parts.push(String(year ?? reference.getUTCFullYear()));
  if (parts.length !== 3) return null;
  const [first, second, last] = parts;
  const month = monthOf(first) ?? monthOf(second);
  const dayText = monthOf(first) === null ? first : second;
  if (month === null || !isDigits(dayText) || !isDigits(last) || last.length !== 4) return null;
  const day = Number(dayText);
  let date = new Date(Date.UTC(Number(last), month, day));
  if (date.getUTCMonth() !== month || date.getUTCDate() !== day) return null;
  if (year === null && date.getTime() > reference.getTime()) date = new Date(Date.UTC(date.getUTCFullYear() - 1, month, day));
  return date.toISOString().slice(0, 10);
}

/** The UTC day of a time, `YYYY-MM-DD`. */
export const isoDay = (ms) => new Date(ms).toISOString().slice(0, 10);
const isoTime = (ms) => (typeof ms === "number" ? new Date(ms).toISOString() : null);

/** strftime("%b %d, %Y") of a `YYYY-MM-DD` day. */
function displayDay(day) {
  const [year, month, date] = day.split("-");
  return `${MONTHS[Number(month) - 1]} ${date}, ${year}`;
}

/** The day of the climb of an album row: its date, else the day it was added (album_climb_timestamp). */
export const climbDay = (row) => row.data.dateIso || isoDay(row.createdAt);

// ── Images ──────────────────────────────────────────────────────────────────

/** The face path of a climber as the club app serves it; the shim resolves it to the row's image (demo/shim.js). */
export const facePath = (name) => `/images/climber/${encodeURIComponent(name)}/face`;

/** sized_google_image_url of main.py: a Google Photos image at `size` pixels; any other URL stays. */
export function sizedImage(url, size) {
  if (typeof url !== "string" || !url.includes("googleusercontent.com")) return url ?? "";
  const at = url.indexOf("=");
  return `${at === -1 ? url : url.slice(0, at)}=s${size}-rw`;
}

/** What demo/shim.js needs to resolve `/images/...` paths without a request: each face and meme image by key. */
export function imageIndexOf(crewRows, memeRows) {
  return {
    climbers: Object.fromEntries(crewRows.filter((row) => row.data.imageUrl).map((row) => [row.data.name, row.data.imageUrl])),
    memes: Object.fromEntries(memeRows.filter((row) => row.data.imageUrl).map((row) => [row.id, row.data.imageUrl])),
  };
}

// ── Crew (store.py _climber_rows) ───────────────────────────────────────────

/** The name of a skill or achievement item, which a row holds as a string or as { name, learnedIn }. */
export const itemName = (item) => (typeof item === "string" ? item : (item?.name ?? ""));
const itemSource = (item) => (typeof item === "string" ? null : (item?.learnedIn ?? null));

/** Climbs, first day and visited locations per climber name, from the album rows. */
export function participation(albumRows) {
  const stats = new Map();
  for (const row of albumRows) {
    const day = climbDay(row);
    const location = row.data.location || null;
    for (const name of new Set(row.data.crew ?? [])) {
      const stat = stats.get(name) ?? { climbs: 0, firstSeen: null, locations: new Set() };
      stat.climbs += 1;
      if (stat.firstSeen === null || day < stat.firstSeen) stat.firstSeen = day;
      if (location) stat.locations.add(location);
      stats.set(name, stat);
    }
  }
  return stats;
}

/** One climber as GET /api/crew answers it. */
export function climberOf(row, stat, albumsByUrl, now) {
  const { name } = row.data;
  const skills = row.data.skills ?? [];
  const achievements = row.data.achievements ?? [];
  const climbs = stat?.climbs ?? 0;
  const firstSeen = stat?.firstSeen ?? null;
  const locationsVisited = [...(stat?.locations ?? [])].sort();
  const level = levelOf({ skills: skills.length, achievements: achievements.length, climbs, locations: locationsVisited.length });
  const sources = (items) =>
    Object.fromEntries(
      items
        .filter((item) => albumsByUrl.has(itemSource(item)))
        .map((item) => {
          const album = albumsByUrl.get(itemSource(item)).data;
          return [itemName(item), { url: album.url, title: album.title, date: album.date }];
        }),
    );
  return {
    name,
    ...(row.sample && { readOnly: true }),
    location: row.data.homeLocations ?? [],
    skills: skills.map(itemName),
    achievements: achievements.map(itemName),
    tags: row.data.tags ?? [],
    skill_sources: sources(skills),
    achievement_sources: sources(achievements),
    climbs,
    is_new: firstSeen !== null && firstSeen >= isoDay(now - NEW_CLIMBER_WINDOW_DAYS * DAY_MS),
    first_seen_at: firstSeen,
    first_climb_date: firstSeen === null ? null : displayDay(firstSeen),
    level: level.total,
    level_from_skills: level.fromSkills,
    level_from_climbs: level.fromClimbs,
    level_from_achievements: level.fromAchievements,
    level_from_locations: level.fromLocations,
    locations_visited: locationsVisited,
    face: facePath(name),
    created_at: isoTime(row.createdAt),
    updated_at: isoTime(row.updatedAt),
  };
}

/** GET /api/crew: every climber, highest level first, then by name (get_all_climbers). */
export function crewList(crewRows, albumRows, now = Date.now()) {
  const stats = participation(albumRows);
  const albumsByUrl = new Map(albumRows.map((row) => [row.data.url, row]));
  return crewRows
    .map((row) => climberOf(row, stats.get(row.data.name), albumsByUrl, now))
    .sort((a, b) => b.level - a.level || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
}

/**
 * The skills or achievements of a crew row after `wanted` replaces them: kept items keep where they were learned
 * (_set_climber_items of store.py); a new item records no album.
 */
export function replaceItems(current, wanted) {
  const byName = new Map((current ?? []).map((item) => [itemName(item), item]));
  return wanted.map((name) => byName.get(name) ?? { name, learnedIn: null });
}

/** record_learned_items of store.py: the items not held yet, each tagged with the album. */
export function learnedItems(current, wanted, albumUrl) {
  const held = new Set((current ?? []).map(itemName));
  return wanted.filter((name) => !held.has(name)).map((name) => ({ name, learnedIn: albumUrl }));
}

// ── Albums (routes/albums.py get_enriched_albums) ───────────────────────────

/** GET /api/albums/enriched: newest climb first, then most recently updated. */
export function enrichedAlbums(albumRows, crewRows, now = Date.now()) {
  const newNames = new Set(crewList(crewRows, albumRows, now).filter((c) => c.is_new).map((c) => c.name));
  return [...albumRows]
    .sort((a, b) => (climbDay(a) < climbDay(b) ? 1 : climbDay(a) > climbDay(b) ? -1 : b.updatedAt - a.updatedAt))
    .map((row) => {
      const album = row.data;
      return {
        url: album.url,
        metadata: {
          ...(row.sample && { readOnly: true }),
          title: album.title ?? "",
          description: album.description ?? "",
          date: album.date ?? "",
          date_iso: climbDay(row),
          created_at: isoTime(row.createdAt),
          imageUrl: album.imageUrl ?? "",
          location: album.location ?? "",
          url: album.url,
          crew: [...(album.crew ?? [])].sort().map((name) => ({ name, is_new: newNames.has(name), image_url: facePath(name) })),
        },
      };
    });
}

// ── Locations (store.py _location_dict) ─────────────────────────────────────

/** `{ key: value }` of a row as the `[{ key, value }]` of the API, by key. */
export const attributeList = (attributes) =>
  Object.entries(attributes ?? {})
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([key, value]) => ({ key, value: String(value ?? "") }));

/** set_location_attributes of store.py: `["key", ...]` or `[{ key, value }]` as the object of a row. */
export function attributeObject(list) {
  const out = {};
  for (const item of list ?? []) {
    const [key, value] = typeof item === "string" ? [item, ""] : [String(item?.key ?? ""), String(item?.value ?? "")];
    if (key.trim()) out[key.trim()] = value;
  }
  return out;
}

const locationOf = (row) => ({
  ...(row.sample && { readOnly: true }),
  name: row.data.name,
  description: row.data.description || null,
  approach: row.data.approach || null,
  latitude: row.data.latitude ?? null,
  longitude: row.data.longitude ?? null,
  custom_markers: row.data.customMarkers ?? [],
  attributes: attributeList(row.data.attributes),
  owners: row.createdBy ? [row.createdBy] : [],
  created_at: isoTime(row.createdAt),
  updated_at: isoTime(row.updatedAt),
});

/**
 * GET /api/locations, by name. An album location with no row of its own is listed too: the club app creates a
 * location for each album location (_ensure_location), so the demo shows those as empty locations.
 */
export function locationsList(locationRows, albumRows) {
  const listed = locationRows.map(locationOf);
  const known = new Set(listed.map((loc) => loc.name));
  for (const name of new Set(albumRows.map((row) => row.data.location).filter(Boolean))) {
    if (known.has(name)) continue;
    listed.push({ name, description: null, approach: null, latitude: null, longitude: null, custom_markers: [], attributes: [], owners: [], created_at: null, updated_at: null });
  }
  return listed.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
}

/** The location fields of a create or update body, as the row stores them; a field left out stays out. */
export function locationFields(body) {
  const fields = {};
  if (body.description != null) fields.description = String(body.description);
  if (body.approach != null) fields.approach = String(body.approach);
  if (body.latitude != null) fields.latitude = Number(body.latitude);
  if (body.longitude != null) fields.longitude = Number(body.longitude);
  if (Array.isArray(body.custom_markers)) {
    fields.customMarkers = body.custom_markers;
    // _update_location_fields: the primary marker gives the coordinates when the body names none.
    const primary = body.custom_markers.find((marker) => marker && marker.primary);
    if (primary && body.latitude == null && body.longitude == null && Number.isFinite(Number(primary.lat)) && Number.isFinite(Number(primary.lng))) {
      fields.latitude = Number(primary.lat);
      fields.longitude = Number(primary.lng);
    }
  }
  return fields;
}

// ── Memes ───────────────────────────────────────────────────────────────────

/** GET /api/memes, newest first. */
export const memesList = (memeRows) =>
  [...memeRows].sort((a, b) => b.createdAt - a.createdAt).map((row) => ({ ...(row.sample && { readOnly: true }), id: row.id, creator_id: row.createdBy, created_at: isoTime(row.createdAt) }));

// ── Catalog (skills, achievements, location attributes) ─────────────────────

/** The catalog of names: the custom ones of the shared key `catalog` and every one that a row holds, sorted. */
export function catalogOf(kind, catalog, crewRows, locationRows) {
  const found = new Set(catalog?.[kind] ?? []);
  if (kind === "skills" || kind === "achievements") for (const row of crewRows) for (const item of row.data[kind] ?? []) found.add(itemName(item));
  if (kind === "attributes") for (const row of locationRows) for (const key of Object.keys(row.data.attributes ?? {})) found.add(key);
  found.delete("");
  return [...found].sort();
}

// ── Users and roles (permissions.py) ────────────────────────────────────────

/** The club role of a kitshn caller: `control` on the site is the admin, `use` a member, anything else waits. */
export const roleOf = (me) => (me?.canControl ? "admin" : me?.canUse ? "user" : "pending");

/** build_session_permissions of auth.py for a role. */
export function permissionsOf(role) {
  const admin = role === "admin";
  const member = role !== "pending";
  return {
    can_create_albums: member,
    can_create_crew: member,
    can_create_memes: member,
    can_edit_own_resources: member,
    can_delete_own_resources: member,
    can_edit_all_resources: admin,
    can_delete_all_resources: admin,
    can_manage_users: admin,
  };
}

/** GET /api/auth/user from `kitshn.me()`. The picture path resolves to an initials avatar (demo/shim.js). */
export function authUserOf(me) {
  if (!me?.signedIn || !me.principalId || roleOf(me) === "pending") return { authenticated: false, user: null };
  const role = roleOf(me);
  const name = me.name || "Climber";
  return {
    authenticated: true,
    user: {
      id: me.principalId,
      email: name.includes("@") ? name : "",
      name,
      picture: `/api/profile-picture/${encodeURIComponent(me.principalId)}`,
      verified_email: true,
      role,
      permissions: permissionsOf(role),
    },
  };
}

// ── Import of scripts/demo_export.py ────────────────────────────────────────

/** A row id of the site (`[A-Za-z0-9_-]{1,64}`) that one natural key always maps to, so an import runs twice safely. */
export async function rowId(kind, key) {
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(key)));
  return `${kind}-${[...digest.slice(0, 12)].map((byte) => byte.toString(16).padStart(2, "0")).join("")}`;
}

/**
 * The rows of an export folder (scripts/demo_export.py), each with its row id and, for crew and memes, the image
 * path that the import uploads first. An export of another version is refused.
 */
export async function rowsFromExport(exported) {
  if (exported?.version !== 1) throw new Error("This is no export of scripts/demo_export.py (version 1).");
  const album = async (each) => ({
    id: await rowId("album", each.url),
    data: {
      url: each.url,
      title: each.title ?? "",
      description: each.description ?? "",
      date: each.date ?? "",
      dateIso: each.dateIso ?? null,
      imageUrl: each.imageUrl ?? "",
      location: each.location ?? null,
      crew: each.crew ?? [],
    },
  });
  const person = async (each) => ({
    id: await rowId("crew", each.name),
    image: each.image ?? null,
    data: {
      name: each.name,
      homeLocations: each.homeLocations ?? [],
      skills: each.skills ?? [],
      achievements: each.achievements ?? [],
      tags: each.tags ?? [],
      imageUrl: "",
      uploadId: null,
    },
  });
  const meme = async (each) => ({
    id: await rowId("meme", each.id),
    image: each.image,
    data: { imageUrl: "", uploadId: null, creator: "", importedFrom: each.id },
  });
  const location = async (each) => ({
    id: await rowId("location", each.name),
    data: {
      name: each.name,
      description: each.description ?? "",
      approach: each.approach ?? "",
      latitude: each.latitude ?? null,
      longitude: each.longitude ?? null,
      attributes: each.attributes ?? {},
    },
  });
  return {
    albums: await Promise.all((exported.albums ?? []).map(album)),
    crew: await Promise.all((exported.crew ?? []).map(person)),
    memes: await Promise.all((exported.memes ?? []).map(meme)),
    locations: await Promise.all((exported.locations ?? []).map(location)),
  };
}

/** The rows as an export of scripts/demo_export.py (version 1), so GET /api/admin/export imports again. */
export function exportOf({ albums, crew, memes, locations }) {
  return {
    version: 1,
    albums: albums.map((row) => ({ ...row.data })),
    crew: crew.map((row) => {
      const { imageUrl, uploadId, ...data } = row.data;
      return data;
    }),
    memes: memes.map((row) => ({ id: row.data.importedFrom ?? row.id, creator: row.data.creator ?? "" })),
    locations: locations.map((row) => ({ ...row.data })),
  };
}
