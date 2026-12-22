/**
 * Puts the pictures of an export into the site, through a browser in which an administrator is signed in.
 *
 *   npm ci --prefix club
 *   node scripts/move/upload-pictures.mjs https://climbing-next.example.com ~/move
 *
 * A window opens. Sign in there. The script waits, uploads each picture and writes it into its row. It skips what is there
 * already, so a second run continues after a problem. The browser keeps its session in <export folder>/browser.
 *
 * Another import empties the pictures of the rows. <export folder>/uploads.txt has the id of every file that this script
 * uploaded, so the next run first deletes those that no row shows any more.
 */
import { appendFile, readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { join, resolve } from "node:path";
import { argv } from "node:process";
import { fileURLToPath, pathToFileURL } from "node:url";

const { chromium } = createRequire(new URL("../../club/package.json", import.meta.url))("playwright");
const SIGN_IN_MS = 10 * 60_000;

/** @param {string} site @param {string} folder */
export async function uploadPictures(site, folder, { headless = false, log = console.log } = {}) {
  const pictures = JSON.parse(await readFile(join(folder, "pictures.json"), "utf8"));
  const byRow = Map.groupBy(pictures, ({ collection, id }) => `${collection}/${id}`);
  const browser = await chromium.launchPersistentContext(join(folder, "browser"), { headless, serviceWorkers: "block" });
  try {
    const page = browser.pages()[0] ?? (await browser.newPage());
    await page.goto(new URL("/privacy", site).href);
    await signIn(page, site, log);
    const noted = join(folder, "uploads.txt");
    const earlier = (await readFile(noted, "utf8").catch(() => "")).split("\n").filter(Boolean);
    const deleted = await page.evaluate(deleteUnused, earlier);
    if (deleted > 0) log(`${deleted} pictures of an earlier run deleted, because no row shows them.`);
    await page.exposeFunction("noteUpload", (id) => appendFile(noted, `${id}\n`));
    const result = { uploaded: 0, skipped: 0, missing: 0 };
    for (const [row, all] of byRow) {
      const files = await Promise.all(all.map(async (each) => ({ ...each, base64: await readFile(join(folder, each.file), "base64") })));
      const outcome = await page.evaluate(putIntoRow, files);
      result[outcome] += outcome === "missing" ? 1 : files.length;
      log(`${outcome.padEnd(8)} ${row}`);
    }
    log(`${result.uploaded} pictures uploaded, ${result.skipped} were there already, ${result.missing} rows are missing.`);
    return result;
  } finally {
    await browser.close();
  }
}

/** Waits until the visitor is an administrator of the club. */
async function signIn(page, site, log) {
  const isAdministrator = () =>
    page.evaluate(async () => {
      const response = await fetch("/_kitshn/me").catch(() => null);
      return response?.ok ? (await response.json()).canControl === true : false;
    });
  const until = Date.now() + SIGN_IN_MS;
  let asked = false;
  while (!(await isAdministrator().catch(() => false))) {
    if (!asked) log(`Sign in as an administrator in the window: ${site}`);
    asked = true;
    if (Date.now() > until) throw new Error("Nobody signed in as an administrator.");
    await page.waitForTimeout(2000);
  }
}

/** Runs in the page. The site refuses to delete a file that a row shows (409), and does not know a deleted one (404). */
async function deleteUnused(ids) {
  const { default: kitshn } = await import("/_kitshn/sdk.js");
  let deleted = 0;
  for (const id of ids) {
    try {
      await kitshn.deleteUpload(id);
      deleted += 1;
    } catch (error) {
      if (error.status !== 409 && error.status !== 404) throw error;
    }
  }
  return deleted;
}

/** Runs in the page. All pictures of one row go in with one change, so a row never shows only some of them. */
async function putIntoRow(files) {
  const { default: kitshn } = await import("/_kitshn/sdk.js");
  const [{ collection, id, field }] = files;
  const rows = kitshn.collection(collection);
  const row = await rows.get(id).catch((error) => {
    if (error.status === 404) return null;
    throw error;
  });
  if (!row) return "missing";
  const stored = row.data[field];
  if (Array.isArray(stored) ? stored.length > 0 : stored) return "skipped";
  const pictures = [];
  for (const { base64, contentType, file, width, height } of files) {
    const bytes = Uint8Array.from(atob(base64), (letter) => letter.charCodeAt(0));
    const upload = await kitshn.upload(new Blob([bytes], { type: contentType }), { filename: file.split("/").at(-1) });
    await window.noteUpload(upload.id);
    pictures.push({ upload: upload.id, width, height });
  }
  await rows.patch(id, { [field]: field === "pictures" ? pictures : pictures[0] }, { ifRevision: row.revision });
  return "uploaded";
}

if (import.meta.url === pathToFileURL(argv[1] ?? "").href) {
  const [, , site, folder] = argv;
  if (!site || !folder) {
    console.error(`Usage: node ${fileURLToPath(import.meta.url)} <address of the site> <folder of the export>`);
    process.exit(1);
  }
  await uploadPictures(site, resolve(folder));
}
