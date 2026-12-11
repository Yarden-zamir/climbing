// The Crew page: static/js/pages/crew.js and routes/crew.py over the `crew` collection, with the `crewstats` query
// standing in for the derived columns of _climber_rows in store.py.
import { dialog, field, h, input, kitshn, listAll, me, report, shrinkImage, toast, watch } from "./app.js";
import { crewTable, names, rowId } from "./model.js";

const crew = kitshn.collection("crew");
const albums = kitshn.collection("albums");
const body = document.querySelector("#crew-body");
const highlight = new URLSearchParams(location.search).get("highlight");

const badges = (items, kind) =>
  items.map((item) => {
    const label = typeof item === "string" ? item : item.name;
    const source = typeof item === "string" ? null : item.learnedIn;
    return source
      ? h("a", { class: `${kind}-badge learned-badge`, href: `/?album=${encodeURIComponent(source)}`, title: "Learned in this album" }, label, h("span", { class: "learned-mark" }, "⚡"))
      : h("span", { class: `${kind}-badge` }, label);
  });

function line(entry) {
  const { row, name, climbs, locations, isNew, level, climbsToNext } = entry;
  const person = row.data;
  const mine = me.canControl || (me.canUse && row.createdBy === me.principalId);
  return h(
    "tr",
    { class: name === highlight ? "highlighted-crew" : undefined, id: `crew-${row.id}` },
    h("td", { dataset: { label: "Face" } }, h("div", { class: "crew-face-container" }, h("img", { class: `crew-face${isNew ? " new-climber" : ""}`, src: person.imageUrl || "/static/favicon/android-chrome-192x192.png", alt: name }))),
    h("td", { dataset: { label: "Name" } }, name, isNew ? h("span", { class: "demo-new", title: `First climb ${entry.firstClimb}` }, " NEW") : null),
    h("td", { dataset: { label: "Location" } }, (person.homeLocations ?? []).join(", ")),
    h(
      "td",
      { dataset: { label: "Attributes" } },
      h("div", { class: "demo-badges" }, badges(person.skills ?? [], "skill"), badges(person.achievements ?? [], "achievement"), badges(person.tags ?? [], "tag"), locations.map((each) => h("a", { class: "location-badge", href: `/locations/?highlight=${encodeURIComponent(each)}` }, each))),
    ),
    h("td", { dataset: { label: "Level" } }, h("span", { class: "level-badge", title: `${level.fromSkills} from skills, ${level.fromClimbs} from climbs, ${level.fromAchievements} from achievements, ${level.fromLocations} from locations${climbsToNext ? `; ${climbsToNext} climbs to the next level` : ""}` }, level.total)),
    h("td", { dataset: { label: "Climbs" } }, h("a", { class: "climbs-badge", href: `/?people=${encodeURIComponent(name)}` }, climbs)),
    h("td", {}, mine ? h("button", { class: "demo-edit inline", title: "Edit", onclick: () => edit(row) }, "✏️") : null),
  );
}

async function render() {
  const [rows, stats] = await Promise.all([listAll(crew), kitshn.query("crewstats")]);
  const table = crewTable(rows, stats.rows);
  body.replaceChildren(...(table.length ? table.map(line) : [h("tr", {}, h("td", { colSpan: 7, class: "empty-state" }, "No crew yet."))]));
  document.querySelector("#toolbar").replaceChildren(me.canUse ? h("button", { class: "submit-btn", onclick: () => edit(null) }, "➕ Add crew member") : "");
  if (highlight) document.querySelector(".highlighted-crew")?.scrollIntoView({ block: "center" });
}

const itemsText = (items) => (items ?? []).map((item) => (typeof item === "string" ? item : item.name)).join(", ");
/** Keeps the album where an item was learned when the item stays. */
const items = (text, before) => names(text).map((name) => ({ name, learnedIn: (before ?? []).find((item) => item.name === name)?.learnedIn ?? null }));

async function edit(row) {
  const person = row?.data;
  const fields = [
    field("Name", input("name", { required: true, value: person?.name ?? "", readOnly: row !== null, maxLength: 100 })),
    field("Home locations", input("homeLocations", { value: (person?.homeLocations ?? []).join(", ") })),
    field("Skills", input("skills", { value: itemsText(person?.skills) })),
    field("Achievements", input("achievements", { value: itemsText(person?.achievements) })),
    field("Tags", input("tags", { value: (person?.tags ?? []).join(", ") })),
    field("Face", input("face", { type: "file", accept: "image/*" })),
  ];
  const remove = h("button", { type: "button", class: "btn btn-secondary", hidden: row === null }, "🗑️ Delete");
  const form = dialog(row ? `Edit ${person.name}` : "Add crew member", fields, { extra: [remove] });
  remove.onclick = async () => {
    remove.closest("dialog").close();
    if (!confirm(`Delete ${person.name}?`)) return;
    await crew.delete(row.id).catch((error) => toast(error.message, "error"));
    if (person.uploadId) await kitshn.deleteUpload(person.uploadId).catch(() => {});
  };
  const data = await form;
  if (data === null) return;
  const next = {
    name: data.get("name").trim(),
    homeLocations: names(data.get("homeLocations")),
    skills: items(data.get("skills"), person?.skills),
    achievements: items(data.get("achievements"), person?.achievements),
    tags: names(data.get("tags")),
  };
  const face = data.get("face");
  try {
    if (face instanceof File && face.size > 0) {
      const upload = await kitshn.upload(await shrinkImage(face));
      if (person?.uploadId) await kitshn.deleteUpload(person.uploadId).catch(() => {});
      Object.assign(next, { imageUrl: upload.url, uploadId: upload.id });
    }
    if (row) await crew.patch(row.id, next, { ifVersion: row.version });
    else {
      await crew.add({ imageUrl: "", uploadId: null, ...next }, { id: await rowId("crew", next.name) });
      report({ type: "crew_member_added", name: next.name, imageUrl: next.imageUrl ?? "" });
    }
  } catch (error) {
    toast(error.status === 409 ? (row ? "Someone changed this climber meanwhile; try again." : "That name is taken.") : error.message, "error");
  }
}

watch([crew, albums], render);
