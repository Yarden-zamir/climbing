// The Locations page: routes/management.py (locations, attributes) over the `locations` collection. The club app
// draws a map; the demo links each crag to a map instead, to stay a page with no library.
import { dialog, field, h, input, kitshn, listAll, me, toast, watch } from "./app.js";
import { rowId } from "./model.js";

const locations = kitshn.collection("locations");
const albums = kitshn.collection("albums");
const container = document.querySelector("#locations-container");
const highlight = new URLSearchParams(location.search).get("highlight");

function place(row, albumCount) {
  const spot = row.data;
  const mine = me.canControl || (me.canUse && row.createdBy === me.principalId);
  const hasPoint = typeof spot.latitude === "number" && typeof spot.longitude === "number";
  return h(
    "article",
    { class: `demo-location${spot.name === highlight ? " highlighted" : ""}` },
    h("h3", {}, "📍 ", spot.name, mine ? h("button", { class: "demo-edit inline", title: "Edit", onclick: () => edit(row) }, "✏️") : null),
    spot.description ? h("p", {}, spot.description) : null,
    spot.approach ? h("p", { class: "demo-muted" }, "Approach: ", spot.approach) : null,
    h(
      "div",
      { class: "demo-badges" },
      Object.entries(spot.attributes ?? {}).map(([key, value]) => h("span", { class: "tag-badge" }, `${key}: ${value}`)),
      h("a", { class: "climbs-badge", href: `/?location=${encodeURIComponent(spot.name)}` }, `${albumCount} albums`),
      hasPoint ? h("a", { class: "location-badge", href: `https://www.google.com/maps?q=${spot.latitude},${spot.longitude}`, target: "_blank", rel: "noopener" }, "Map") : null,
    ),
  );
}

async function render() {
  const [rows, albumRows] = await Promise.all([listAll(locations), listAll(albums)]);
  const counts = new Map();
  for (const album of albumRows) if (album.data.location) counts.set(album.data.location, (counts.get(album.data.location) ?? 0) + 1);
  rows.sort((a, b) => a.data.name.localeCompare(b.data.name));
  container.replaceChildren(...(rows.length ? rows.map((row) => place(row, counts.get(row.data.name) ?? 0)) : [h("div", { class: "empty-state" }, "No locations yet.")]));
  document.querySelector("#toolbar").replaceChildren(me.canUse ? h("button", { class: "submit-btn", onclick: () => edit(null) }, "➕ Add location") : "");
  if (highlight) container.querySelector(".highlighted")?.scrollIntoView({ block: "center" });
}

/** `rock: limestone, grades: 5-7` as attributes; a pair with no value keeps an empty one. */
const attributesOf = (text) =>
  Object.fromEntries(
    String(text)
      .split(",")
      .map((pair) => pair.split(":").map((part) => part.trim()))
      .filter(([key]) => key)
      .map(([key, ...value]) => [key, value.join(":")]),
  );
const numberOrNull = (text) => (String(text).trim() === "" || Number.isNaN(Number(text)) ? null : Number(text));

async function edit(row) {
  const spot = row?.data;
  const remove = h("button", { type: "button", class: "btn btn-secondary", hidden: row === null }, "🗑️ Delete");
  const form = dialog(
    row ? `Edit ${spot.name}` : "Add location",
    [
      field("Name", input("name", { required: true, value: spot?.name ?? "", readOnly: row !== null, maxLength: 100 })),
      field("Description", input("description", { value: spot?.description ?? "" })),
      field("Approach", input("approach", { value: spot?.approach ?? "" })),
      field("Latitude", input("latitude", { inputMode: "decimal", value: spot?.latitude ?? "" })),
      field("Longitude", input("longitude", { inputMode: "decimal", value: spot?.longitude ?? "" })),
      field("Attributes (key: value, ...)", input("attributes", { value: Object.entries(spot?.attributes ?? {}).map(([k, v]) => `${k}: ${v}`).join(", ") })),
    ],
    { extra: [remove] },
  );
  remove.onclick = async () => {
    remove.closest("dialog").close();
    if (confirm(`Delete ${spot.name}?`)) await locations.delete(row.id).catch((error) => toast(error.message, "error"));
  };
  const data = await form;
  if (data === null) return;
  const next = {
    name: data.get("name").trim(),
    description: data.get("description").trim(),
    approach: data.get("approach").trim(),
    latitude: numberOrNull(data.get("latitude")),
    longitude: numberOrNull(data.get("longitude")),
    attributes: attributesOf(data.get("attributes")),
  };
  try {
    if (row) await locations.patch(row.id, next, { ifVersion: row.version });
    else await locations.add(next, { id: await rowId("location", next.name) });
  } catch (error) {
    toast(error.status === 409 ? "That location exists or changed meanwhile." : error.message, "error");
  }
}

watch([locations, albums], render);
