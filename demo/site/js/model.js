// The rules of the club app that the demo pages share. No DOM here, so demo/test runs it in Node.

/** NEW_ALBUM_WINDOW_DAYS of static/js/albums.js. */
export const NEW_ALBUM_WINDOW_DAYS = 7;
/** NEW_CLIMBER_WINDOW_DAYS of dates.py. */
export const NEW_CLIMBER_WINDOW_DAYS = 14;
const CLIMBS_PER_LEVEL = 5;
const DAY_MS = 24 * 60 * 60 * 1000;

/** The level of a climber, as calculate_climber_level in store.py. */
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

/** As calculate_climbs_to_next_level in store.py. */
export const climbsToNextLevel = (climbs) => (climbs % CLIMBS_PER_LEVEL === 0 ? 0 : CLIMBS_PER_LEVEL - (climbs % CLIMBS_PER_LEVEL));

/** Whether a `YYYY-MM-DD` day lies within `days` before `now`. */
export function isWithinDays(dayIso, days, now = Date.now()) {
  if (typeof dayIso !== "string" || dayIso === "") return false;
  const day = Date.parse(`${dayIso}T00:00:00`);
  if (Number.isNaN(day)) return false;
  const age = (now - day) / DAY_MS;
  return age >= 0 && age <= days;
}

/** A Google Photos image at `size` pixels, as sized_google_image_url in main.py; any other URL stays. */
export function sizedImage(url, size) {
  if (typeof url !== "string" || !url.includes("googleusercontent.com")) return url ?? "";
  const at = url.indexOf("=");
  return `${at === -1 ? url : url.slice(0, at)}=s${size}-rw`;
}

/** Albums newest first: by the day of the climb, then by when they were added. */
export function sortAlbums(rows) {
  return [...rows].sort(
    (a, b) => (b.data.dateIso ?? "").localeCompare(a.data.dateIso ?? "") || b.createdAt - a.createdAt,
  );
}

/**
 * The crew table: each `crew` row with its stats from the `crewstats` query (whose `locations` is JSON text), its
 * level and whether it is new, highest level first.
 */
export function crewTable(crewRows, statRows, now = Date.now()) {
  const stats = new Map(statRows.map((row) => [row.name, row]));
  return crewRows
    .map((row) => {
      const stat = stats.get(row.data.name);
      const locations = stat?.locations ? JSON.parse(stat.locations) : [];
      const climbs = stat?.climbs ?? 0;
      const skills = row.data.skills ?? [];
      const achievements = row.data.achievements ?? [];
      return {
        row,
        name: row.data.name,
        climbs,
        firstClimb: stat?.firstClimb ?? null,
        locations,
        isNew: isWithinDays(stat?.firstClimb, NEW_CLIMBER_WINDOW_DAYS, now),
        level: levelOf({ skills: skills.length, achievements: achievements.length, climbs, locations: locations.length }),
        climbsToNext: climbsToNextLevel(climbs),
      };
    })
    .sort((a, b) => b.level.total - a.level.total || a.name.localeCompare(b.name));
}

/** A row id of the site (`[A-Za-z0-9_-]{1,64}`) that one natural key always maps to, so an import runs twice safely. */
export async function rowId(kind, key) {
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(key)));
  return `${kind}-${[...digest.slice(0, 12)].map((byte) => byte.toString(16).padStart(2, "0")).join("")}`;
}

/** Splits `a, b,, c` into trimmed names with no blanks and no repeats. */
export const names = (text) => [...new Set(String(text ?? "").split(",").map((each) => each.trim()).filter(Boolean))];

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
