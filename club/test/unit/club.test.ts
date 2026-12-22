import { describe, expect, it } from "vitest";
import { buildClub, filterAlbums, nameProblem, readSort, sameName, sameWords, sortCrew, DEFAULT_SORT, type StoredClub } from "../../src/model/club";

const NOW = Date.parse("2026-06-20T12:00:00Z");
const row = (id: string, createdAt = 0) => ({ id, revision: "r", createdBy: null, createdAt });
const climber = (id: string, name: string, more = {}) => ({ ...row(id), name, homes: [], skills: [], achievements: [], tags: [], face: null, ...more });
const album = (id: string, day: string, crew: string[], location: string | null = null) => ({
  ...row(id, Date.parse("2026-01-01T12:00:00Z")), url: `https://photos.app.goo.gl/${id}`, title: id, description: "", date: "", day, cover: "", location, crew,
});
const place = (id: string, name: string) => ({ ...row(id), name, description: "", approach: "", markers: [], attributes: [{ key: "Shade", value: "" }] });

const stored: StoredClub = {
  crew: [
    climber("leo", "Leo Brook", { skills: [{ name: "Belay" }] }),
    climber("ari", "Ari Fern", { skills: [{ name: "Belay" }, { name: "Climber", album: "a1" }], achievements: [{ name: "First lead" }] }),
    climber("ivy", "Ivy Stone"),
  ],
  albums: [
    album("a1", "2026-01-10", ["leo", "ari", "gone"], "cove"),
    ...["2026-02-01", "2026-02-02", "2026-02-03", "2026-02-04"].map((day, index) => album(`b${index}`, day, ["ari"], "deleted")),
    album("new", "2026-06-18", ["ivy"], "cove"),
    album("undated", "", ["leo"]),
  ],
  locations: [place("ridge", "Sunset Ridge"), place("cove", "Juniper Cove")],
  memes: [],
  catalog: [{ ...row("c"), kind: "skill", name: "Belay" }, { ...row("d"), kind: "skill", name: "Anchors" }],
};
const club = buildClub(stored, NOW);
const find = (name: string) => club.crew.find((each) => each.name === name)!;

describe("the club", () => {
  it("counts a level for the start, a skill, five climbs, an achievement and a visited place", () => {
    expect(find("Ari Fern").level).toEqual({ total: 1 + 2 + 1 + 1 + 1, skills: 2, climbs: 1, achievements: 1, locations: 1 });
    expect(find("Leo Brook").level).toMatchObject({ total: 3, climbs: 0 });
  });

  it("leaves out climbers and places that somebody deleted", () => {
    expect(club.albums.find((each) => each.id === "a1")!.crew.map((each) => each.name)).toEqual(["Ari Fern", "Leo Brook"]);
    expect(club.albums.find((each) => each.id === "b0")!.location).toBeNull();
  });

  it("puts the latest climb first and falls back to the day somebody added the album", () => {
    expect(club.albums.map((each) => each.id)).toEqual(["new", "b3", "b2", "b1", "b0", "a1", "undated"]);
    expect(club.albums.at(-1)!.climbed).toBe("2026-01-01");
  });

  it("knows who is new and since when", () => {
    expect(find("Ivy Stone")).toMatchObject({ isNew: true, firstClimb: "2026-06-18" });
    expect(find("Leo Brook")).toMatchObject({ isNew: false, firstClimb: "2026-01-01" });
  });

  it("offers every name that is in use, also when the catalog misses it", () => {
    expect(club.catalog.skill.map(({ name, row }) => [name, row !== null])).toEqual([["Anchors", true], ["Belay", true], ["Climber", false]]);
    expect(club.catalog.attribute.map(({ name }) => name)).toEqual(["Shade"]);
  });

  it("lists the places with the most albums first", () => {
    expect(club.locations.map((each) => [each.name, each.albums.length])).toEqual([["Juniper Cove", 2], ["Sunset Ridge", 0]]);
  });
});

describe("the order of the crew", () => {
  const order = (sortKey: string, sortDir: string) => sortCrew(club.crew, readSort({ sortKey, sortDir })).map((each) => each.name.split(" ")[0]);
  it("shows new climbers first, then the highest level", () => {
    expect(sortCrew(club.crew, DEFAULT_SORT).map((each) => each.name)).toEqual(["Ivy Stone", "Ari Fern", "Leo Brook"]);
  });
  it("sorts by each column in both directions", () => {
    expect(order("name", "asc")).toEqual(["Ari", "Ivy", "Leo"]);
    expect(order("name", "desc")).toEqual(["Leo", "Ivy", "Ari"]);
    expect(order("climbs", "desc")).toEqual(["Ari", "Leo", "Ivy"]);
    expect(order("level", "asc")).toEqual(["Ivy", "Leo", "Ari"]);
  });
  it("ignores a stored order that it does not know", () => {
    for (const broken of [null, "name", { sortKey: "age", sortDir: "asc" }, { sortKey: "name" }]) expect(readSort(broken)).toBe(DEFAULT_SORT);
  });
});

describe("the album filter", () => {
  const shown = (people: string[], locations: string[]) => filterAlbums(club.albums, { people, locations }).map((each) => each.id);
  it("needs everybody, and any of the places", () => {
    expect(shown(["Ari Fern", "Leo Brook"], [])).toEqual(["a1"]);
    expect(shown([], ["Juniper Cove", "Sunset Ridge"])).toEqual(["new", "a1"]);
    expect(shown(["ari-fern"], ["juniper cove"])).toEqual(["a1"]);
    expect(shown([], [])).toHaveLength(7);
  });
});

describe("names", () => {
  it("compares them without case, spaces and punctuation, in every script", () => {
    expect(sameName("Mina Vale", "mina-vale")).toBe(true);
    expect(sameName("מינה", "מינה ")).toBe(true);
    expect(sameName("מינה", "ליאו")).toBe(false);
  });
  it("keeps two grades apart that differ in a sign", () => {
    expect([sameWords("6a", "6a+"), sameWords(" Lead belay", "lead Belay")]).toEqual([false, true]);
  });

  it("refuses an empty, long, doubled or comma name", () => {
    expect(nameProblem("Rae Park", ["Leo Brook"])).toBeNull();
    for (const wrong of ["", "x".repeat(101), "leo brook", "Park, Rae"]) expect(nameProblem(wrong, ["Leo Brook"])).toEqual(expect.any(String));
  });
});
