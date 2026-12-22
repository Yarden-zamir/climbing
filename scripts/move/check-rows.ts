/**
 * Reads exported rows with the code of the app, and names what the app would leave out. export.py runs this, so its report
 * follows the rules of the app (club/src/model/rows.ts) and repeats none of them.
 *
 *   node scripts/move/check-rows.ts snapshot.json
 */
import { readFileSync } from "node:fs";
import { readers, type Collection } from "../../club/src/model/rows.ts";

type Row = { collection: Collection; id: string; data: Record<string, unknown> };
const { rows } = JSON.parse(readFileSync(process.argv[2]!, "utf8")) as { rows: Row[] };

/** The places in a value that the app reads in another way, such as `markers[1]`. */
function lost(stored: unknown, shown: unknown, path = ""): string[] {
  if (Array.isArray(stored) && Array.isArray(shown)) {
    // The app drops an item that it cannot read, and the ones behind it move up.
    let next = 0;
    return stored.flatMap((item, index) => {
      const inside = lost(item, shown[next], `${path}[${index}]`);
      if (inside.length === 0 || stored.length === shown.length) next++;
      return inside.length === 0 ? [] : stored.length === shown.length ? inside : [`${path}[${index}]`];
    });
  }
  if (isObject(stored) && isObject(shown))
    return Object.keys(stored).flatMap((key) => lost(stored[key], shown[key], path ? `${path}.${key}` : key));
  return Object.is(stored, shown) ? [] : [path];
}
const isObject = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

const report = { "rows that the app does not show": [] as string[], "parts that the app does not show": [] as string[] };
for (const { collection, id, data } of rows) {
  // Its pictures come later, and export.py names a meme that has none.
  if (collection === "memes") continue;
  const label = `${collection}: ${data.name || data.title || data.url || id}`;
  const shown = readers[collection](data);
  if (!shown) report["rows that the app does not show"].push(label);
  else report["parts that the app does not show"].push(...lost(data, shown).map((path) => `${label}: ${path}`));
}
console.log(JSON.stringify(report));
