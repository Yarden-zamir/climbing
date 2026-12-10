import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import { CREW_STATS_SQL } from "../site.recipe.ts";
import { climbsToNextLevel, crewTable, isWithinDays, levelOf, names, rowId, rowsFromExport, sortAlbums } from "../site/js/model.js";

// A copy of ROWS_SCHEMA in kitshn (packages/edge/src/v3/shared/site-data.ts): the table that a named query reads.
const ROWS_SCHEMA = `CREATE TABLE rows (
  collection TEXT NOT NULL,
  id         TEXT NOT NULL,
  data_json  TEXT NOT NULL,
  version    INTEGER NOT NULL DEFAULT 1,
  created_by TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (collection, id)
)`;

const NOW = Date.parse("2025-10-01T12:00:00Z");

function crewStats(albums) {
  const db = new DatabaseSync(":memory:");
  db.exec(ROWS_SCHEMA);
  const insert = db.prepare("INSERT INTO rows (collection, id, data_json, created_at, updated_at) VALUES (?, ?, ?, ?, ?)");
  albums.forEach((album, index) => insert.run("albums", `a${index}`, JSON.stringify(album), NOW, NOW));
  insert.run("crew", "c0", JSON.stringify({ name: "Ari", crew: ["not an album"] }), NOW, NOW);
  return db.prepare(CREW_STATS_SQL).all().map((row) => ({ ...row }));
}

describe("the crewstats query", () => {
  it("counts climbs, the first climb and distinct locations per climber", () => {
    const stats = crewStats([
      { crew: ["Ari", "Bo"], dateIso: "2025-09-27", location: "Ein Prat" },
      { crew: ["Ari"], dateIso: "2025-01-03", location: "Ein Prat" },
      { crew: ["Ari"], dateIso: null, location: "Nahal Me'arot" },
      { crew: ["Bo"], dateIso: "2025-09-30", location: "" },
    ]);
    expect(stats).toEqual([
      { name: "Ari", climbs: 3, firstClimb: "2025-01-03", locations: JSON.stringify(["Ein Prat", "Nahal Me'arot"]) },
      { name: "Bo", climbs: 2, firstClimb: "2025-09-27", locations: JSON.stringify(["Ein Prat"]) },
    ]);
  });

  it("falls back to the day the album was added when it has no date", () => {
    const [ari] = crewStats([{ crew: ["Ari"], dateIso: null, location: null }]);
    expect(ari).toMatchObject({ climbs: 1, firstClimb: "2025-10-01", locations: "[]" });
  });
});

describe("levels (store.py)", () => {
  it("adds one level per skill, achievement and location and one per five climbs", () => {
    expect(levelOf({ skills: 2, achievements: 1, climbs: 12, locations: 3 })).toEqual({
      total: 9,
      fromSkills: 2,
      fromClimbs: 2,
      fromAchievements: 1,
      fromLocations: 3,
    });
    expect([0, 1, 4, 5, 12].map(climbsToNextLevel)).toEqual([0, 4, 1, 0, 3]);
  });

  it("builds the crew table from rows and stats, highest level first", () => {
    const row = (name, skills) => ({ id: name, data: { name, skills, achievements: [] } });
    const table = crewTable(
      [row("Bo", []), row("Ari", ["Lead"]), row("Cy", [])],
      [
        { name: "Ari", climbs: 6, firstClimb: "2025-01-03", locations: '["Ein Prat"]' },
        { name: "Bo", climbs: 1, firstClimb: "2025-09-27", locations: "[]" },
      ],
      NOW,
    );
    expect(table.map(({ name, level, isNew, climbsToNext }) => [name, level.total, isNew, climbsToNext])).toEqual([
      ["Ari", 4, false, 4],
      ["Bo", 1, true, 4],
      ["Cy", 1, false, 0],
    ]);
  });
});

describe("helpers", () => {
  it("knows recent days", () => {
    expect(isWithinDays("2025-09-27", 7, NOW)).toBe(true);
    expect(isWithinDays("2025-09-01", 7, NOW)).toBe(false);
    expect(isWithinDays("2025-10-05", 7, NOW)).toBe(false);
    expect(isWithinDays(null, 7, NOW)).toBe(false);
  });

  it("sorts albums by climb day, then by when they were added", () => {
    const album = (id, dateIso, createdAt) => ({ id, data: { dateIso }, createdAt });
    const sorted = sortAlbums([album("old", "2024-01-01", 3), album("new", "2025-01-01", 1), album("undated", null, 9), album("same", "2025-01-01", 2)]);
    expect(sorted.map((each) => each.id)).toEqual(["same", "new", "old", "undated"]);
  });

  it("splits names", () => {
    expect(names(" Ari, Bo,, Ari ,")).toEqual(["Ari", "Bo"]);
  });

  it("maps one natural key to one valid row id", async () => {
    const id = await rowId("album", "https://photos.app.goo.gl/a");
    expect(id).toMatch(/^album-[0-9a-f]{24}$/);
    expect(await rowId("album", "https://photos.app.goo.gl/a")).toBe(id);
    expect(await rowId("album", "https://photos.app.goo.gl/b")).not.toBe(id);
  });
});

describe("rowsFromExport", () => {
  it("turns an export of scripts/demo_export.py into rows", async () => {
    const rows = await rowsFromExport({
      version: 1,
      albums: [{ url: "https://photos.app.goo.gl/a", title: "Crag day", dateIso: "2025-09-27", crew: ["Ari"], location: "Ein Prat" }],
      crew: [{ name: "Ari", homeLocations: ["Tel Aviv"], skills: [{ name: "Lead", learnedIn: null }], image: "images/climber/x.webp" }],
      memes: [{ id: "m1", image: "images/meme/y.png" }],
      locations: [{ name: "Ein Prat", latitude: 31.8, longitude: 35.3 }],
    });
    expect(rows.albums[0]).toEqual({
      id: await rowId("album", "https://photos.app.goo.gl/a"),
      data: {
        url: "https://photos.app.goo.gl/a",
        title: "Crag day",
        description: "",
        date: "",
        dateIso: "2025-09-27",
        imageUrl: "",
        location: "Ein Prat",
        crew: ["Ari"],
      },
    });
    expect(rows.crew[0]).toMatchObject({ image: "images/climber/x.webp", data: { name: "Ari", tags: [], uploadId: null } });
    expect(rows.memes[0]).toMatchObject({ image: "images/meme/y.png", data: { importedFrom: "m1" } });
    expect(rows.locations[0].data).toMatchObject({ name: "Ein Prat", attributes: {}, approach: "" });
  });

  it("refuses another file", async () => {
    await expect(rowsFromExport({ albums: [] })).rejects.toThrow("version 1");
  });
});
