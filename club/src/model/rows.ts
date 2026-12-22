/**
 * What the club stores: one type for each collection, and one reader for each.
 *
 * A member can write any JSON through the site's own routes, so nothing past this file trusts a stored row. A reader
 * keeps what has the right type and replaces the rest with an empty value. Things point at each other by row id: a
 * climber or a place changes its name in one row, and a deleted one disappears from every album by itself.
 */
/** A picture by the id of its upload. The address comes from the id (src/pictures.ts), so no row can point anywhere else. */
export type Picture = { upload: string; width?: number; height?: number };
/** A skill or an achievement, with the album of the day when somebody noted it. */
export type Learned = { name: string; album?: string };

export type Climber = {
  name: string;
  homes: string[];
  skills: Learned[];
  achievements: Learned[];
  tags: string[];
  face: Picture | null;
};
export type Album = {
  /** The shared Google Photos link. */
  url: string;
  title: string;
  description: string;
  /** The date as Google Photos words it, such as `Sep 27 – 28, 2025`. */
  date: string;
  /** The first day of the climb as `YYYY-MM-DD`, or empty. */
  day: string;
  /** The address of the cover at Google Photos. */
  cover: string;
  location: string | null;
  crew: string[];
};
export type Marker = { emoji: string; label: string; lat: number; lng: number };
export type Attribute = { key: string; value: string };
export type Location = {
  name: string;
  description: string;
  approach: string;
  /** The first marker is where the place is: the overview and the navigation links use it. */
  markers: Marker[];
  attributes: Attribute[];
};
export type Meme = { pictures: Picture[] };
export type CatalogKind = "skill" | "achievement" | "attribute";
export type CatalogEntry = { kind: CatalogKind; name: string };
export type JoinRequest = { email: string };

export type Rows = {
  crew: Climber;
  albums: Album;
  locations: Location;
  memes: Meme;
  catalog: CatalogEntry;
};
export type Collection = keyof Rows;

/** A stored thing with what kitshn knows about its row. */
export type Kept<T> = T & { id: string; revision: string; createdBy: string | null; createdAt: number };

type Fields = Record<string, unknown>;
const fields = (value: unknown): Fields =>
  typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Fields) : {};
const text = (value: unknown) => (typeof value === "string" ? value : "");
const list = <T>(value: unknown, read: (item: unknown) => T | null): T[] =>
  Array.isArray(value) ? value.map(read).filter((item) => item !== null) : [];
const word = (value: unknown) => text(value) || null;

/** The ids of kitshn. A dot or a slash would lead out of the uploads: every visitor asks for the address of a picture. */
const UPLOAD_ID = /^[A-Za-z0-9_-]{1,64}$/;
function readPicture(value: unknown): Picture | null {
  const { upload, width, height } = fields(value);
  if (!UPLOAD_ID.test(text(upload))) return null;
  const size = Number(width) > 0 && Number(height) > 0 ? { width: Number(width), height: Number(height) } : {};
  return { upload: text(upload), ...size };
}

function readLearned(value: unknown): Learned | null {
  const { name, album } = fields(value);
  return text(name) ? { name: text(name), ...(text(album) ? { album: text(album) } : {}) } : null;
}

function readMarker(value: unknown): Marker | null {
  const { emoji, label, lat, lng } = fields(value);
  if (typeof lat !== "number" || typeof lng !== "number" || !Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  return { emoji: text(emoji) || "📍", label: text(label), lat, lng };
}

function readAttribute(value: unknown): Attribute | null {
  const { key, value: content } = fields(value);
  return text(key) ? { key: text(key), value: text(content) } : null;
}

const ALBUM_LINK = /^https:\/\/photos\.app\.goo\.gl\/[a-zA-Z0-9]+$/;
export const isAlbumLink = (url: string) => ALBUM_LINK.test(url);

/** Each reader gives null for a row that the pages cannot show at all. */
export const readers: { [C in Collection]: (data: unknown) => Rows[C] | null } = {
  crew(data) {
    const row = fields(data);
    if (!text(row.name)) return null;
    return {
      name: text(row.name),
      homes: list(row.homes, word),
      skills: list(row.skills, readLearned),
      achievements: list(row.achievements, readLearned),
      tags: list(row.tags, word),
      face: readPicture(row.face),
    };
  },
  albums(data) {
    const row = fields(data);
    // The link becomes an `href`, so nothing but a Google Photos link may pass.
    if (!isAlbumLink(text(row.url))) return null;
    return {
      url: text(row.url),
      title: text(row.title),
      description: text(row.description),
      date: text(row.date),
      day: /^\d{4}-\d{2}-\d{2}$/.test(text(row.day)) ? text(row.day) : "",
      cover: /^https:\/\/[a-z0-9-]+\.googleusercontent\.com\//.test(text(row.cover)) ? text(row.cover) : "",
      location: text(row.location) || null,
      crew: list(row.crew, word),
    };
  },
  locations(data) {
    const row = fields(data);
    if (!text(row.name)) return null;
    return {
      name: text(row.name),
      description: text(row.description),
      approach: text(row.approach),
      markers: list(row.markers, readMarker),
      attributes: list(row.attributes, readAttribute),
    };
  },
  memes(data) {
    const pictures = list(fields(data).pictures, readPicture);
    return pictures.length > 0 ? { pictures } : null;
  },
  catalog(data) {
    const { kind, name } = fields(data);
    if ((kind !== "skill" && kind !== "achievement" && kind !== "attribute") || !text(name)) return null;
    return { kind, name: text(name) };
  },
};
