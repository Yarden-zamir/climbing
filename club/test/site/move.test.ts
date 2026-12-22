/** The export of the old database: what it writes has to be what the new app reads, field by field. */
import { execFileSync } from "node:child_process";
import { copyFileSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildClub, DEFAULT_SORT, readSort, type StoredClub } from "../../src/model/club";
import { readers, type Collection } from "../../src/model/rows";
import type { Snapshot } from "../support/site";

const MOVE = fileURLToPath(new URL("../../../scripts/move/", import.meta.url));
const folder = mkdtempSync(join(tmpdir(), "club-export-"));
const run = (script: string, ...args: string[]) => execFileSync("uv", ["run", join(MOVE, script), ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
const read = (name: string) => JSON.parse(readFileSync(join(folder, name), "utf8"));
/** Writes into a copy of the old database what only years of use bring. */
const change = (db: string, statements: [sql: string, value?: string][]) =>
  execFileSync("uv", ["run", "python", "-c", "import duckdb, json, sys\ncon = duckdb.connect(sys.argv[1])\nfor sql, *values in json.loads(sys.argv[2]): con.execute(sql, values)\ncon.close()", join(folder, db), JSON.stringify(statements)], { cwd: MOVE });
const exportTo = (out: string, db = "climbing.duckdb") => run("export.py", "--db", join(folder, db), "--members", join(folder, "members.json"), "--out", join(folder, out));

type PictureEntry = { file: string; contentType: string; width: number; height: number; collection: string; id: string; field: string };
let snapshot: Snapshot;
let pictures: PictureEntry[];
let printed: string;
beforeAll(() => {
  run("sample.py", "--db", join(folder, "climbing.duckdb"));
  printed = exportTo("move");
  snapshot = read("move/snapshot.json");
  pictures = read("move/pictures.json");
}, 120_000);
afterAll(() => rmSync(folder, { recursive: true, force: true }));

const rowsOf = (collection: string) => snapshot.rows.filter((row) => row.collection === collection);
const named = (name: string) => snapshot.rows.find((row) => [(row.data as { name?: string }).name, (row.data as { title?: string }).title].includes(name))!;

describe("the export", () => {
  it("writes rows that the app reads without a loss", () => {
    for (const row of snapshot.rows) {
      const { collection, data } = row;
      // The pictures come later, with their own script.
      if (collection === "memes") expect(data).toEqual({ pictures: [] });
      else expect(readers[collection as Collection](data)).toEqual(data);
    }
  });

  it("holds every kind of thing, with everything that hangs on it", () => {
    const { counts } = read("move/report.json");
    for (const [name, count] of Object.entries(counts).filter(([name]) => name in readers)) expect(rowsOf(name), name).toHaveLength(count as number);
    expect(counts).toMatchObject({ crew: 7, albums: 6, locations: 4, memes: 3, "pictures of crew": 7, "pictures of memes": 4, preferences: 1 });
    expect(named("Mina Vale").data).toMatchObject({ homes: ["Haifa"], tags: ["Founder"] });
    expect(named("Sunset Ridge").data).toMatchObject({
      approach: "Follow the ridge trail for ten minutes.",
      attributes: expect.arrayContaining([{ key: "Shade", value: "Morning" }]),
      markers: expect.arrayContaining([expect.objectContaining({ lat: 32.741, lng: 35.071 })]),
    });
  });

  it("joins them by id, so every album finds its crew and its place", () => {
    const rows = (name: string) => rowsOf(name).map((row) => ({ ...row, ...row.data, revision: "" }));
    const club = buildClub(Object.fromEntries(["crew", "albums", "locations", "memes", "catalog"].map((name) => [name, rows(name)])) as unknown as StoredClub);
    const album = club.albums.find((each) => each.title === "Above the clouds")!;
    expect(album.crew.map((climber) => climber.name)).toEqual(["Ari Fern", "Mina Vale", "Rae Park"]);
    expect(album.location?.name).toBe("Sunset Ridge");
    const mina = album.crew[1]!;
    expect(mina.achievements).toContainEqual({ name: "Multi pitch", album: album.id });
  });

  it("gives each thing to its first owner, and to nobody when that one is no Member", () => {
    expect(named("Golden hour").createdBy).toBe("local-owner");
    expect(named("Rae Park").createdBy).toBeNull();
    expect(new Set(snapshot.rows.map((row) => row.createdBy))).toEqual(new Set(["local-owner", "local-use", null]));
    expect(read("move/report.json")["to check"]["several owners"]).toHaveLength(2);
  });

  it("keeps when somebody added a thing", () => {
    for (const row of snapshot.rows) {
      expect(Number.isInteger(row.createdAt)).toBe(true);
      expect(row.createdAt).toBeLessThanOrEqual(Date.now());
    }
    expect(new Set(rowsOf("crew").map((row) => row.createdAt)).size).toBeGreaterThan(5);
  });

  it("lists each picture with the row that shows it", () => {
    for (const picture of pictures) {
      expect(existsSync(join(folder, "move", picture.file))).toBe(true);
      expect(snapshot.rows.some((row) => row.collection === picture.collection && row.id === picture.id)).toBe(true);
      expect(picture.width * picture.height).toBeGreaterThan(0);
    }
  });

  it("keeps a preference under the key of its member", () => {
    expect(snapshot.kv).toMatchObject([{ scope: "p:local-use", key: "crew_sort", value: { sortKey: "name", sortDir: "asc" } }]);
    expect(readSort(snapshot.kv[0]!.value)).not.toEqual(DEFAULT_SORT);
  });

  it("gives the same ids again, so a second import changes nothing", () => {
    exportTo("again");
    expect(read("again/snapshot.json")).toEqual(snapshot);
  });

  it("keeps an odd value, or names what the app would not show", () => {
    copyFileSync(join(folder, "climbing.duckdb"), join(folder, "odd.duckdb"));
    const markers = (...points: object[]) => JSON.stringify(points.map((point) => ({ emoji: "🧗", label: "Wall", ...point })));
    change("odd.duckdb", [
      ["UPDATE albums SET url = url || '?share=1' WHERE title = 'Sea breeze'"],
      ["UPDATE locations SET custom_markers = ? WHERE name = 'Sunset Ridge'", markers({ lat: "32.5", lng: "35.25" }, { lat: "north", lng: 35 }, { lat: 32, lng: 35 })],
      ["UPDATE locations SET custom_markers = ? WHERE name = 'Moonstone'", markers({ lat: null, lng: null })],
      ["INSERT INTO locations (name) VALUES ('Cove, north side')"],
      ["INSERT INTO user_preferences VALUES ('google-1002', 'theme', '\"dark\"'), ('google-1001', 'crew_sort', '{\"sortKey\": \"new\", \"sortDir\": 1}')"],
    ]);
    exportTo("odd", "odd.duckdb");
    const { rows, kv } = read("odd/snapshot.json") as Snapshot;
    const place = (name: string) => readers.locations(rows.find((row) => row.collection === "locations" && (row.data as { name: string }).name === name)!.data)!;
    expect(place("Sunset Ridge").markers).toMatchObject([{ lat: 32.5, lng: 35.25 }, { lat: 32, lng: 35 }]);
    expect(place("Moonstone").markers).toMatchObject([{ label: "Parking", lat: 32.861 }]);
    expect(kv.map(({ value }) => value)).toEqual([{ sortKey: "new", sortDir: "desc" }, { sortKey: "name", sortDir: "asc" }]);
    expect(read("odd/report.json")["to check"]).toMatchObject({
      "rows that the app does not show": ["albums: Sea breeze"],
      "parts that the app does not show": ["locations: Moonstone: markers[0]", "locations: Sunset Ridge: markers[1]"],
      "names with a comma": ["location: Cove, north side"],
      "preferences that the app does not have": ["google-1002: theme"],
    });
  });

  it("names nothing when the app shows everything", () => {
    const names = Object.keys(read("move/report.json")["to check"]);
    expect(names.filter((name) => name.includes("does not"))).toEqual([]);
  });

  it("prints numbers, and no name or address", () => {
    for (const secret of ["Mina", "example.com", "photos.app.goo.gl", "Sunset"]) expect(printed).not.toContain(secret);
  });

  it("stops at an account map that it cannot use", () => {
    const wrong = join(folder, "wrong.json");
    writeFileSync(wrong, JSON.stringify(["google-1001"]));
    expect(() => run("export.py", "--db", join(folder, "climbing.duckdb"), "--members", wrong, "--out", join(folder, "wrong"))).toThrow();
  });
});
