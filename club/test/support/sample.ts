/** A made-up club. `local-use` and `local-owner` are the names that `kitshn try` gives to a member and an administrator. */
import type { Rows } from "../../src/model/rows.ts";
import type { Snapshot } from "./site.ts";

export const MEMBER = "local-use";
export const ADMINISTRATOR = "local-owner";
const DAY = 24 * 60 * 60 * 1000;
const dayBefore = (days: number) => new Date(Date.now() - days * DAY).toISOString().slice(0, 10);

type Sample = { [C in keyof Rows]: Record<string, [createdBy: string | null, data: Rows[C]]> };
const climber = { homes: [], skills: [], achievements: [], tags: [], face: null };
const album = { description: "", date: "", cover: "https://lh3.googleusercontent.com/made-up", location: null, crew: [] };
const place = { description: "", approach: "", markers: [], attributes: [] };

export const SAMPLE = {
  crew: {
    mina: [ADMINISTRATOR, { ...climber, name: "Mina Vale", homes: ["Haifa"], skills: [{ name: "Belay" }, { name: "Lead belay" }] }],
    leo: [MEMBER, { ...climber, name: "Leo Brook", homes: ["Tel Aviv"], skills: [{ name: "Belay" }] }],
    ari: [null, { ...climber, name: "Ari Fern" }],
  },
  albums: {
    ridge: [
      ADMINISTRATOR,
      { ...album, url: "https://photos.app.goo.gl/MadeUpRidge", title: "Golden hour", day: dayBefore(100), location: "ridge", crew: ["mina", "leo"] },
    ],
    cove: [
      MEMBER,
      { ...album, url: "https://photos.app.goo.gl/MadeUpCove", title: "Sea breeze", day: dayBefore(2), location: "cove", crew: ["mina", "ari"] },
    ],
  },
  locations: {
    ridge: [
      ADMINISTRATOR,
      {
        ...place,
        name: "Sunset Ridge",
        description: "A west-facing wall.",
        markers: [
          { emoji: "🅿️", label: "Parking", lat: 32.741, lng: 35.071 },
          { emoji: "🧗", label: "Wall", lat: 32.742, lng: 35.073 },
        ],
        attributes: [{ key: "Shade", value: "Morning" }],
      },
    ],
    cove: [MEMBER, { ...place, name: "Juniper Cove", markers: [{ emoji: "🅿️", label: "Parking", lat: 32.602, lng: 34.921 }] }],
  },
  memes: {},
  catalog: {
    belay: [ADMINISTRATOR, { kind: "skill", name: "Belay" }],
    pitch: [ADMINISTRATOR, { kind: "achievement", name: "Multi pitch" }],
    shade: [ADMINISTRATOR, { kind: "attribute", name: "Shade" }],
  },
} satisfies Sample;

export const sampleClub = (): Snapshot => ({
  version: 1,
  kv: [],
  rows: Object.entries(SAMPLE as Sample).flatMap(([collection, rows]) =>
    Object.entries(rows).map(([id, [createdBy, data]], index) => {
      const at = Date.now() - (100 - index) * DAY;
      return { collection, id, data, version: 1, createdBy, createdAt: at, updatedAt: at };
    }),
  ),
});
