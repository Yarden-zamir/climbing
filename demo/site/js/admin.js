// The Admin page (`control` on the site): import a DuckDB export, send an announcement, refresh album metadata.
import { api, field, h, input, kitshn, listAll, me } from "./app.js";
import { rowsFromExport } from "./model.js";

const root = document.querySelector("#admin");
const log = h("pre", { class: "demo-log" });
const say = (line) => {
  log.textContent += `${line}\n`;
  log.scrollTop = log.scrollHeight;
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

/**
 * Adds the rows of an export folder (scripts/demo_export.py) that the site does not hold yet, uploading crew faces and
 * memes first. A row that exists stays as it is, so running the import twice adds nothing.
 */
async function importFolder(files) {
  const byPath = new Map(files.map((file) => [file.webkitRelativePath.split("/").slice(1).join("/"), file]));
  const manifest = byPath.get("export.json");
  if (!manifest) return say("The folder has no export.json: pick the folder that scripts/demo_export.py wrote.");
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
      if (row.image) {
        const file = byPath.get(row.image);
        if (!file) {
          say(`${name}: ${row.image} is missing from the folder; the row goes in without an image.`);
        } else {
          const upload = await kitshn.upload(file);
          Object.assign(row.data, { imageUrl: upload.url, uploadId: upload.id });
        }
      }
      await collection.add(row.data, { id: row.id });
      added++;
    }
    say(`${name}: added ${added}, already there ${skipped}.`);
  }
  say("Import done.");
}

/** Reads every album page again and writes what changed, as perform_album_metadata_refresh. */
async function refreshMetadata() {
  const albums = kitshn.collection("albums");
  let updated = 0;
  let errors = 0;
  for (const row of await listAll(albums)) {
    const answer = await api("meta", { url: row.data.url });
    if (!answer.ok) {
      errors++;
      say(`${row.data.title}: ${answer.error}`);
      continue;
    }
    const { title, description, imageUrl, date, dateIso } = answer.meta;
    const fresh = { title, description, imageUrl, date, dateIso };
    if (Object.entries(fresh).every(([key, value]) => row.data[key] === value)) continue;
    await albums.patch(row.id, fresh, { ifVersion: row.version }).then(
      () => updated++,
      (error) => (errors++, say(`${row.data.title}: ${error.message}`)),
    );
  }
  say(`Refresh done: ${updated} updated, ${errors} errors.`);
}

async function broadcast(event) {
  event.preventDefault();
  const form = event.target;
  const data = new FormData(form);
  const call = await kitshn.hook("broadcast", { title: data.get("title"), body: data.get("body") }).catch((error) => (say(`Not sent: ${error.message}`), null));
  if (!call) return;
  say(`Announcement queued (${call.deliveryId}).`);
  call.onStatus?.((delivery) => say(`Announcement ${delivery.status}.`));
  form.reset();
}

if (!me.canControl) root.replaceChildren(h("div", { class: "empty-state" }, "The admin page needs control on this site."));
else {
  const folder = h("input", { type: "file", webkitdirectory: true, multiple: true, onchange: (e) => importFolder([...e.target.files]).catch((error) => say(`Import stopped: ${error.message}`)) });
  root.replaceChildren(
    h("section", { class: "demo-panel" }, h("h2", {}, "Import from the club database"), h("p", {}, "Run ", h("code", {}, "uv run scripts/demo_export.py --db <climbing.duckdb> --out demo-export"), ", then pick the folder ", h("code", {}, "demo-export"), "."), folder),
    h(
      "section",
      { class: "demo-panel" },
      h("h2", {}, "Announcement to every device"),
      h("form", { class: "demo-form", onsubmit: broadcast }, field("Title", input("title", { required: true, maxLength: 120 })), field("Message", input("body", { required: true, maxLength: 240 })), h("button", { class: "submit-btn" }, "Send")),
    ),
    h("section", { class: "demo-panel" }, h("h2", {}, "Album metadata"), h("p", {}, "Read every album page again and update titles, dates and covers."), h("button", { class: "submit-btn", onclick: () => refreshMetadata().catch((error) => say(error.message)) }, "Refresh now")),
    log,
  );
}
