import { describe, expect, it } from "vitest";
import { parseAlbumDate as workerParseAlbumDate } from "../worker/src/dates.ts";
import {
  attributeList,
  attributeObject,
  authUserOf,
  catalogOf,
  climbsToNextLevel,
  crewList,
  enrichedAlbums,
  exportOf,
  levelOf,
  locationsList,
  memesList,
  parseAlbumDate,
  replaceItems,
  rowId,
  rowsFromExport,
} from "../shim/model.js";

const NOW = Date.parse("2025-10-01T12:00:00Z");
const DAY = 24 * 60 * 60 * 1000;
const row = (id, data, extra = {}) => ({ id, data, version: 1, createdBy: "p-ari", createdAt: NOW - 30 * DAY, updatedAt: NOW - 30 * DAY, ...extra });

const albums = [
  row("a1", { url: "https://photos.app.goo.gl/a1", title: "Crag day", description: "", date: "Sep 27, 2025", dateIso: "2025-09-27", imageUrl: "https://lh3.googleusercontent.com/x=w1200", location: "Ein Prat", crew: ["Bo", "Ari"] }),
  row("a2", { url: "https://photos.app.goo.gl/a2", title: "Winter", description: "", date: "Jan 3, 2025", dateIso: "2025-01-03", imageUrl: "", location: "Ein Prat", crew: ["Ari"] }),
  row("a3", { url: "https://photos.app.goo.gl/a3", title: "Undated", description: "", date: "", dateIso: null, imageUrl: "", location: "Nahal Me'arot", crew: ["Ari"] }, { createdAt: NOW - 2 * DAY }),
];
const crew = [
  row("c1", { name: "Ari", homeLocations: ["Tel Aviv"], skills: [{ name: "Lead", learnedIn: "https://photos.app.goo.gl/a2" }, "Belay"], achievements: [], tags: ["route setter"], imageUrl: "/seed/images/climber/ari.webp", uploadId: null }),
  row("c2", { name: "Bo", homeLocations: [], skills: [], achievements: [{ name: "First 6a", learnedIn: null }], tags: [], imageUrl: "", uploadId: null }),
  row("c3", { name: "Cy", homeLocations: [], skills: [], achievements: [], tags: [], imageUrl: "", uploadId: null }),
];

describe("GET /api/crew (store.py _climber_rows)", () => {
  it("derives climbs, levels, sources and the new badge from the rows", () => {
    const [ari, bo, cy] = crewList(crew, albums, NOW);
    expect(ari).toMatchObject({
      name: "Ari",
      location: ["Tel Aviv"],
      skills: ["Lead", "Belay"],
      tags: ["route setter"],
      skill_sources: { Lead: { url: "https://photos.app.goo.gl/a2", title: "Winter", date: "Jan 3, 2025" } },
      climbs: 3,
      first_seen_at: "2025-01-03",
      first_climb_date: "Jan 03, 2025",
      is_new: false,
      locations_visited: ["Ein Prat", "Nahal Me'arot"],
      level: 5,
      level_from_skills: 2,
      level_from_climbs: 0,
      level_from_locations: 2,
      face: "/images/climber/Ari/face",
    });
    // Bo's first climb lies within NEW_CLIMBER_WINDOW_DAYS; Cy never climbed, so it is not new.
    expect([bo.name, bo.is_new, bo.level, bo.achievements]).toEqual(["Bo", true, 3, ["First 6a"]]);
    expect([cy.name, cy.is_new, cy.climbs, cy.first_climb_date]).toEqual(["Cy", false, 0, null]);
  });

  it("counts levels as store.py", () => {
    expect(levelOf({ skills: 2, achievements: 1, climbs: 12, locations: 3 }).total).toBe(9);
    expect([0, 1, 4, 5, 12].map(climbsToNextLevel)).toEqual([0, 4, 1, 0, 3]);
  });

  it("keeps where a kept skill was learned when an edit replaces the list", () => {
    expect(replaceItems(crew[0].data.skills, ["Lead", "Anchors"])).toEqual([
      { name: "Lead", learnedIn: "https://photos.app.goo.gl/a2" },
      { name: "Anchors", learnedIn: null },
    ]);
  });
});

describe("GET /api/albums/enriched", () => {
  it("lists newest climb first with the crew of each album, sorted, with faces and new badges", () => {
    const list = enrichedAlbums(albums, crew, NOW);
    expect(list.map((album) => album.metadata.date_iso)).toEqual(["2025-09-29", "2025-09-27", "2025-01-03"]);
    expect(list[1]).toEqual({
      url: "https://photos.app.goo.gl/a1",
      metadata: {
        title: "Crag day",
        description: "",
        date: "Sep 27, 2025",
        date_iso: "2025-09-27",
        created_at: new Date(NOW - 30 * DAY).toISOString(),
        imageUrl: "https://lh3.googleusercontent.com/x=w1200",
        location: "Ein Prat",
        url: "https://photos.app.goo.gl/a1",
        crew: [
          { name: "Ari", is_new: false, image_url: "/images/climber/Ari/face" },
          { name: "Bo", is_new: true, image_url: "/images/climber/Bo/face" },
        ],
      },
    });
  });
});

describe("locations, memes and the catalog", () => {
  const locations = [row("l1", { name: "Ein Prat", description: "Shady", approach: "", latitude: 31.8, longitude: 35.3, attributes: { Shade: "morning", Kids: "" } })];

  it("lists each location with its attributes as {key, value} and lists album locations that have no row", () => {
    expect(locationsList(locations, albums)).toEqual([
      expect.objectContaining({ name: "Ein Prat", description: "Shady", approach: null, attributes: [{ key: "Kids", value: "" }, { key: "Shade", value: "morning" }], owners: ["p-ari"], custom_markers: [] }),
      expect.objectContaining({ name: "Nahal Me'arot", latitude: null, attributes: [], owners: [] }),
    ]);
    expect(attributeObject(["Kids", { key: "Shade", value: "noon" }, { key: " ", value: "x" }])).toEqual({ Kids: "", Shade: "noon" });
    expect(attributeList({ b: "2", a: "1" })).toEqual([{ key: "a", value: "1" }, { key: "b", value: "2" }]);
  });

  it("lists memes newest first with their author", () => {
    const memes = [row("m1", { imageUrl: "/a.png" }, { createdAt: 1 }), row("m2", { imageUrl: "/b.png" }, { createdAt: 2, createdBy: "p-bo" })];
    expect(memesList(memes)).toEqual([
      { id: "m2", creator_id: "p-bo", created_at: new Date(2).toISOString() },
      { id: "m1", creator_id: "p-ari", created_at: new Date(1).toISOString() },
    ]);
  });

  it("merges the custom catalog with every name a row holds", () => {
    expect(catalogOf("skills", { skills: ["Rappel"] }, crew, [])).toEqual(["Belay", "Lead", "Rappel"]);
    expect(catalogOf("achievements", {}, crew, [])).toEqual(["First 6a"]);
    expect(catalogOf("attributes", { attributes: ["Water"] }, [], locations)).toEqual(["Kids", "Shade", "Water"]);
  });
});

describe("the signed-in person (routes/auth.py)", () => {
  it("maps kitshn levels to the club roles", () => {
    const me = (level) => ({ signedIn: true, principalId: "p-1", name: "Ari Levi", canUse: level !== "view", canControl: level === "control" });
    expect(authUserOf(me("control")).user).toMatchObject({ id: "p-1", name: "Ari Levi", role: "admin", picture: "/api/profile-picture/p-1", permissions: { can_manage_users: true } });
    expect(authUserOf(me("use")).user).toMatchObject({ role: "user", permissions: { can_create_albums: true, can_edit_all_resources: false } });
    expect(authUserOf(me("view")).user).toMatchObject({ role: "pending", permissions: { can_create_albums: false } });
    expect(authUserOf({ signedIn: false })).toEqual({ authenticated: false, user: null });
  });
});

describe("dates", () => {
  it("parses album dates as the Worker does (both port dates.py)", () => {
    const reference = new Date("2025-10-01T00:00:00Z");
    const samples = ["Sep 27, 2025", "Sat, Sep 27", "Dec 30", "Mar 3 – 5, 2024", "September 9, 2023 📸 12", "Feb 30, 2024", "", "garbage"];
    expect(samples.map((text) => parseAlbumDate(text, reference))).toEqual(samples.map((text) => workerParseAlbumDate(text, reference)));
    expect(parseAlbumDate("Dec 30", reference)).toBe("2024-12-30");
  });
});

describe("export and import (scripts/demo_export.py)", () => {
  it("maps one natural key to one valid row id", async () => {
    const id = await rowId("album", "https://photos.app.goo.gl/a");
    expect(id).toMatch(/^album-[0-9a-f]{24}$/);
    expect(await rowId("album", "https://photos.app.goo.gl/a")).toBe(id);
    expect(await rowId("album", "https://photos.app.goo.gl/b")).not.toBe(id);
  });

  it("turns an export into rows", async () => {
    const rows = await rowsFromExport({
      version: 1,
      albums: [{ url: "https://photos.app.goo.gl/a", title: "Crag day", dateIso: "2025-09-27", crew: ["Ari"], location: "Ein Prat" }],
      crew: [{ name: "Ari", homeLocations: ["Tel Aviv"], skills: [{ name: "Lead", learnedIn: null }], image: "images/climber/x.webp" }],
      memes: [{ id: "m1", image: "images/meme/y.png" }],
      locations: [{ name: "Ein Prat", latitude: 31.8, longitude: 35.3 }],
    });
    expect(rows.albums[0]).toEqual({
      id: await rowId("album", "https://photos.app.goo.gl/a"),
      data: { url: "https://photos.app.goo.gl/a", title: "Crag day", description: "", date: "", dateIso: "2025-09-27", imageUrl: "", location: "Ein Prat", crew: ["Ari"] },
    });
    expect(rows.crew[0]).toMatchObject({ image: "images/climber/x.webp", data: { name: "Ari", tags: [], uploadId: null } });
    expect(rows.memes[0]).toMatchObject({ image: "images/meme/y.png", data: { importedFrom: "m1" } });
    expect(rows.locations[0].data).toMatchObject({ name: "Ein Prat", attributes: {}, approach: "" });
  });

  it("refuses another file", async () => {
    await expect(rowsFromExport({ albums: [] })).rejects.toThrow("version 1");
  });

  it("exports rows that import to the same row ids", async () => {
    const memes = [row(await rowId("meme", "m1"), { imageUrl: "/x.png", uploadId: "u", creator: "Ari", importedFrom: "m1" })];
    const again = await rowsFromExport(exportOf({ albums, crew, memes, locations: [] }));
    expect(again.albums.map((each) => each.data)).toEqual(albums.map((each) => each.data));
    expect(again.crew[0].data).toMatchObject({ name: "Ari", skills: crew[0].data.skills, imageUrl: "" });
    expect(again.memes[0].id).toBe(memes[0].id);
  });
});
