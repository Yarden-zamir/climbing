/**
 * The whole move with a made-up club, on this computer:
 *
 *   npm ci --prefix club && npm run --prefix club build
 *   node scripts/move/rehearse.ts           checks the move and stops
 *   node scripts/move/rehearse.ts --stay    keeps the site running, to look at it
 */
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { serveApp, startSite, type Snapshot } from "../../club/test/support/site.ts";
import { uploadPictures } from "./upload-pictures.mjs";

const here = fileURLToPath(new URL(".", import.meta.url));
const folder = mkdtempSync(join(tmpdir(), "club-move-"));
const run = (script: string, ...args: string[]) => execFileSync("uv", ["run", join(here, script), ...args], { stdio: "inherit" });

const app = await serveApp();
const site = await startSite("owner", app);
try {
  console.log("\n1. A database of the old server");
  run("sample.py", "--db", join(folder, "climbing.duckdb"));

  console.log("\n2. The export");
  run("export.py", "--db", join(folder, "climbing.duckdb"), "--members", join(folder, "members.json"), "--out", join(folder, "move"));

  console.log("\n3. The rows (on kitshn: site.import)");
  const snapshot = JSON.parse(readFileSync(join(folder, "move/snapshot.json"), "utf8")) as Snapshot;
  site.load(snapshot);
  console.log(`${snapshot.rows.length} rows and ${snapshot.kv.length} preferences`);

  console.log("\n4. The pictures");
  const quiet = { headless: true, log: (line: string) => /^\d+ pictures|Sign in/.test(line) && console.log(line) };
  await uploadPictures(site.url, join(folder, "move"), quiet);
  console.log("Again, as after a problem:");
  await uploadPictures(site.url, join(folder, "move"), quiet);
  console.log("After another import, which empties the pictures of the rows:");
  site.load(snapshot);
  await uploadPictures(site.url, join(folder, "move"), quiet);

  console.log("\n5. What arrived");
  const pictures = JSON.parse(readFileSync(join(folder, "move/pictures.json"), "utf8")) as { id: string }[];
  const shown = [
    ...site.rows("crew").map(({ data }) => data.face),
    ...site.rows("memes").flatMap(({ data }) => data.pictures as unknown[]),
  ].filter(Boolean).length;
  const problems = snapshot.rows.filter(({ collection, id, createdBy, createdAt }) => {
    const row = site.rows(collection).find((each) => each.id === id);
    return row?.createdBy !== createdBy || row.createdAt !== createdAt;
  });
  if (shown !== pictures.length || site.uploads() !== pictures.length || problems.length > 0)
    throw new Error(`${shown} of ${pictures.length} pictures arrived, and ${problems.length} rows differ.`);
  console.log(`Every row with its author and its date, and all ${shown} pictures, with no file left over.`);

  if (process.argv.includes("--stay")) {
    console.log(`\nLook at it: ${site.url} (as an administrator). Ctrl-C stops it.`);
    await new Promise((resolve) => process.once("SIGINT", resolve));
  }
} finally {
  await site.stop();
  await app.stop();
  rmSync(folder, { recursive: true, force: true });
}
