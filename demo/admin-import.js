// The demo's own card on the Admin page: import the export folder of scripts/demo_export.py. demo/build-site.mjs adds
// this module to /admin only; it puts one more `action-card` next to the club app's Album Metadata and Export cards.
import kitshn from "/_kitshn/sdk.js";
import { rowsFromExport } from "/demo/shim/model.js";

const card = document.createElement("div");
card.className = "action-card";
card.innerHTML = `
  <h3>📥 Import from the club database</h3>
  <p>Run <code>uv run scripts/demo_export.py --db climbing.duckdb --out demo-export</code>, then pick the folder <code>demo-export</code>. Rows that the demo holds already stay as they are.</p>
  <input type="file" id="demo-import-folder" webkitdirectory multiple hidden>
  <button type="button" id="demo-import-btn" class="action-btn btn-primary">📂 Choose export folder</button>
  <div id="demo-import-result" class="action-result" style="white-space: pre-line"></div>`;

const picker = card.querySelector("#demo-import-folder");
const button = card.querySelector("#demo-import-btn");
const result = card.querySelector("#demo-import-result");
const say = (line, kind = "loading") => {
  result.className = `action-result ${kind}`;
  result.textContent += `${line}\n`;
};

/** Whether the row exists; a missing row answers 404. */
async function exists(collection, id) {
  try {
    await collection.get(id);
    return true;
  } catch (error) {
    if (error.status === 404) return false;
    throw error;
  }
}

/** Adds the rows that the site does not hold yet, uploading crew faces and memes first. A second run adds nothing. */
async function importFolder(files) {
  const byPath = new Map(files.map((file) => [file.webkitRelativePath.split("/").slice(1).join("/"), file]));
  const manifest = byPath.get("export.json");
  if (!manifest) return say("The folder has no export.json: pick the folder that scripts/demo_export.py wrote.", "error");
  const rows = await rowsFromExport(JSON.parse(await manifest.text()));
  for (const name of ["locations", "crew", "albums", "memes"]) {
    const collection = kitshn.collection(name);
    let added = 0;
    let skipped = 0;
    for (const row of rows[name]) {
      if (await exists(collection, row.id)) {
        skipped++;
        continue;
      }
      const file = row.image ? byPath.get(row.image) : null;
      if (row.image && !file) say(`${name}: ${row.image} is missing from the folder; the row goes in without an image.`);
      if (file) {
        const upload = await kitshn.upload(file);
        Object.assign(row.data, { imageUrl: upload.url, uploadId: upload.id });
      }
      await collection.add(row.data, { id: row.id });
      added++;
    }
    say(`${name}: added ${added}, already there ${skipped}.`);
  }
  say("✅ Import done.", "success");
}

button.addEventListener("click", () => picker.click());
picker.addEventListener("change", () => {
  result.textContent = "";
  button.disabled = true;
  importFolder([...picker.files])
    .catch((error) => say(`❌ Import stopped: ${error.message}`, "error"))
    .finally(() => {
      button.disabled = false;
      picker.value = "";
    });
});

document.querySelector("#dashboard .admin-actions")?.append(card);
