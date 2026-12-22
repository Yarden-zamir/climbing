/** The club as the pages show it: the stored rows, joined, counted and sorted. Pure functions, tested in test/unit/club.test.ts. */
import { dayOf, isNewAlbum, isNewClimber } from "./dates";
import type { Album, CatalogEntry, CatalogKind, Climber, Collection, Kept, Location, Meme, Rows } from "./rows";

export type StoredClub = { [C in Collection]: Kept<Rows[C]>[] };

export type ClubAlbum = Omit<Kept<Album>, "crew" | "location"> & {
  crew: ClubClimber[];
  location: ClubLocation | null;
  /** The day of the climb, or the day somebody added the album. */
  climbed: string;
  isNew: boolean;
};
export type ClubLocation = Kept<Location> & { albums: ClubAlbum[] };
export type Level = { total: number; skills: number; climbs: number; achievements: number; locations: number };
export type ClubClimber = Kept<Climber> & {
  albums: ClubAlbum[];
  visited: ClubLocation[];
  level: Level;
  firstClimb: string | null;
  isNew: boolean;
};
export type Club = {
  crew: ClubClimber[];
  /** The latest climb first. */
  albums: ClubAlbum[];
  /** The places with the most albums first. */
  locations: ClubLocation[];
  /** The latest first. */
  memes: Kept<Meme>[];
  catalog: Record<CatalogKind, { name: string; row: Kept<CatalogEntry> | null }[]>;
};

const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name);
export const CLIMBS_PER_LEVEL = 5;

/** A climber starts at level one. Five climbs, a skill, an achievement and a visited place give one level each. */
function levelOf(skills: number, climbs: number, achievements: number, locations: number): Level {
  const fromClimbs = Math.floor(climbs / CLIMBS_PER_LEVEL);
  return { total: 1 + skills + fromClimbs + achievements + locations, skills, climbs: fromClimbs, achievements, locations };
}

export function buildClub(stored: StoredClub, now = Date.now()): Club {
  const crew = new Map<string, ClubClimber>(
    stored.crew.map((row) => [
      row.id,
      { ...row, albums: [], visited: [], level: levelOf(0, 0, 0, 0), firstClimb: null, isNew: false },
    ]),
  );
  const locations = new Map<string, ClubLocation>(stored.locations.map((row) => [row.id, { ...row, albums: [] }]));

  const albums = stored.albums.map((row): ClubAlbum => {
    const climbed = row.day || dayOf(row.createdAt);
    return {
      ...row,
      crew: row.crew.flatMap((id) => crew.get(id) ?? []).sort(byName),
      location: (row.location && locations.get(row.location)) || null,
      climbed,
      isNew: isNewAlbum(climbed, now),
    };
  });
  albums.sort((a, b) => b.climbed.localeCompare(a.climbed) || b.createdAt - a.createdAt);
  for (const album of albums) {
    album.location?.albums.push(album);
    for (const climber of album.crew) climber.albums.push(album);
  }

  for (const climber of crew.values()) {
    const visited = new Set(climber.albums.flatMap((album) => album.location ?? []));
    climber.visited = [...visited].sort(byName);
    climber.level = levelOf(climber.skills.length, climber.albums.length, climber.achievements.length, visited.size);
    climber.firstClimb = climber.albums.at(-1)?.climbed ?? null;
    climber.isNew = climber.firstClimb !== null && isNewClimber(climber.firstClimb, now);
  }

  const names = (kind: CatalogKind, used: string[]) => {
    const entries = new Map<string, Club["catalog"][CatalogKind][number]>(used.map((name) => [name, { name, row: null }]));
    for (const row of stored.catalog) if (row.kind === kind) entries.set(row.name, { name: row.name, row });
    return [...entries.values()].sort(byName);
  };
  return {
    crew: [...crew.values()].sort(byName),
    albums,
    locations: [...locations.values()].sort((a, b) => b.albums.length - a.albums.length || byName(a, b)),
    memes: [...stored.memes].sort((a, b) => b.createdAt - a.createdAt),
    // A name that somebody has is on offer even when the catalog misses it.
    catalog: {
      skill: names("skill", stored.crew.flatMap((row) => row.skills.map((item) => item.name))),
      achievement: names("achievement", stored.crew.flatMap((row) => row.achievements.map((item) => item.name))),
      attribute: names("attribute", stored.locations.flatMap((row) => row.attributes.map((item) => item.key))),
    },
  };
}

// The order of the crew table.

const SORT_KEYS = ["name", "location", "skills", "new", "level", "climbs"] as const;
export type SortKey = (typeof SORT_KEYS)[number];
export type CrewSort = { sortKey: SortKey; sortDir: "asc" | "desc" };
export const DEFAULT_SORT: CrewSort = { sortKey: "new", sortDir: "desc" };

export function readSort(value: unknown): CrewSort {
  const { sortKey, sortDir } = (value ?? {}) as Partial<CrewSort>;
  if (!SORT_KEYS.includes(sortKey as SortKey) || (sortDir !== "asc" && sortDir !== "desc")) return DEFAULT_SORT;
  return { sortKey: sortKey as SortKey, sortDir };
}

const compare: Record<SortKey, (a: ClubClimber, b: ClubClimber) => number> = {
  name: byName,
  location: (a, b) => (a.homes[0] ?? "").localeCompare(b.homes[0] ?? ""),
  skills: (a, b) => a.skills.length + a.tags.length - b.skills.length - b.tags.length,
  new: (a, b) => Number(a.isNew) - Number(b.isNew),
  level: (a, b) => a.level.total - b.level.total,
  climbs: (a, b) => a.albums.length - b.albums.length,
};

export function sortCrew(crew: readonly ClubClimber[], { sortKey, sortDir }: CrewSort): ClubClimber[] {
  const direction = sortDir === "asc" ? 1 : -1;
  return [...crew].sort((a, b) => direction * compare[sortKey](a, b) || b.level.total - a.level.total || byName(a, b));
}

/** This tag keeps somebody in the table and out of the count of the crew. */
export const UNCOUNTED_TAG = "Is Etherial";

/** `Mina Vale`, `mina vale` and `mina-vale` name the same person or place in a shared link. */
export const sameName = (a: string, b: string) => normal(a) === normal(b);
const normal = (name: string) => name.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");

/** `Lead belay` and `lead belay` are the same skill. `6a` and `6a+` are not. */
export const sameWords = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** Why a name cannot be saved, or null. `others` holds the names in use. */
export function nameProblem(name: string, others: readonly string[]): string | null {
  if (!name) return "Enter a name.";
  if (name.length > 100) return "Use 100 characters at most.";
  // Shared links list names with commas between them: /albums?people=Mina,Leo
  if (name.includes(",")) return "Leave out the comma.";
  if (others.some((other) => sameName(other, name))) return `${name} exists already.`;
  return null;
}

export type AlbumFilter = { people: string[]; locations: string[] };
/** The albums in which everybody of `people` was, at one of the `locations`. */
export const filterAlbums = (albums: readonly ClubAlbum[], { people, locations }: AlbumFilter) =>
  albums.filter(
    (album) =>
      people.every((name) => album.crew.some((climber) => sameName(climber.name, name))) &&
      (locations.length === 0 || locations.some((name) => album.location && sameName(album.location.name, name))),
  );
