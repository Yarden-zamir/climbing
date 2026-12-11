// The Albums page: static/js/albums.js and routes/albums.py over the `albums` collection.
import { api, dialog, field, h, input, kitshn, listAll, me, report, toast, watch } from "./app.js";
import { NEW_ALBUM_WINDOW_DAYS, isWithinDays, names, rowId, sizedImage, sortAlbums } from "./model.js";

const albums = kitshn.collection("albums");
const crew = kitshn.collection("crew");
const container = document.querySelector("#albums-container");
const toolbar = document.querySelector("#toolbar");
const params = new URLSearchParams(location.search);
const filter = { person: params.get("people") ?? "", location: params.get("location") ?? "" };
let faces = new Map();
let rows = [];

function card(row) {
  const album = row.data;
  const link = h(
    "a",
    {
      class: `album-card loaded${isWithinDays(album.dateIso, NEW_ALBUM_WINDOW_DAYS) ? " new-album" : ""}`,
      href: album.url,
      target: "_blank",
      rel: "noopener noreferrer",
      dataset: { albumUrl: album.url },
    },
    h("div", { class: "img-container" }, h("img", { src: sizedImage(album.imageUrl, 800), alt: album.title, loading: "lazy", class: "loaded", onerror: (e) => (e.target.style.display = "none") })),
    h(
      "div",
      { class: "album-card-content" },
      h("h3", { dir: "auto" }, album.title),
      h("p", { dir: "auto" }, album.description),
      h(
        "div",
        { class: "album-date" },
        album.date,
        album.location
          ? h("span", { class: "album-location-inline" }, `${album.date ? " · " : ""}📍 `, h("a", { class: "album-location-link", href: `/locations/?highlight=${encodeURIComponent(album.location)}` }, album.location))
          : null,
      ),
    ),
  );
  if ((album.crew ?? []).length > 0)
    link.append(
      h(
        "div",
        { class: "album-crew-stack" },
        album.crew.map((name) =>
          h("a", { class: "album-crew-face-link", href: `/crew/?highlight=${encodeURIComponent(name)}`, title: name }, h("img", { class: "album-crew-face", src: faces.get(name) || "/static/favicon/android-chrome-192x192.png", alt: name })),
        ),
      ),
    );
  if (me.canControl || (me.canUse && row.createdBy === me.principalId))
    link.append(h("button", { class: "demo-edit", title: "Edit crew and location", onclick: (event) => (event.preventDefault(), editAlbum(row)) }, "✏️"));
  return link;
}

function renderToolbar(allRows) {
  const people = [...new Set(allRows.flatMap((row) => row.data.crew ?? []))].sort();
  const places = [...new Set(allRows.map((row) => row.data.location).filter(Boolean))].sort();
  const select = (key, label, options) =>
    h("select", { class: "form-input", onchange: (e) => ((filter[key] = e.target.value), render()) }, h("option", { value: "" }, label), options.map((each) => h("option", { value: each, selected: filter[key] === each }, each)));
  toolbar.replaceChildren(
    select("person", "Everyone", people),
    select("location", "Every location", places),
    me.canUse ? h("button", { class: "submit-btn", onclick: addAlbum }, "➕ Add album") : null,
  );
}

async function render() {
  const [albumRows, crewRows] = await Promise.all([listAll(albums), listAll(crew)]);
  rows = sortAlbums(albumRows);
  faces = new Map(crewRows.map((row) => [row.data.name, row.data.imageUrl]));
  renderToolbar(rows);
  const shown = rows.filter((row) => (!filter.person || (row.data.crew ?? []).includes(filter.person)) && (!filter.location || row.data.location === filter.location));
  container.replaceChildren(...(shown.length ? shown.map(card) : [h("div", { class: "empty-state" }, rows.length ? "No album matches the filter." : "No albums yet.")]));
  const focus = params.get("album");
  if (focus) container.querySelector(`[data-album-url="${CSS.escape(focus)}"]`)?.scrollIntoView({ block: "center" });
}

const crewInput = (value) => input("crew", { value: (value ?? []).join(", "), placeholder: "Ari, Bo", list: "crew-names" });
const crewList = () => h("datalist", { id: "crew-names" }, [...faces.keys()].map((name) => h("option", { value: name })));
const locationList = () =>
  h("datalist", { id: "location-names" }, [...new Set(rows.map((row) => row.data.location).filter(Boolean))].map((name) => h("option", { value: name })));

async function addAlbum() {
  const url = input("url", { type: "url", required: true, placeholder: "https://photos.app.goo.gl/..." });
  const preview = h("div", { class: "album-preview" });
  let meta = null;
  url.onchange = async () => {
    preview.replaceChildren("Reading the album…");
    const answer = await api("meta", { url: url.value });
    meta = answer.ok ? answer.meta : null;
    preview.replaceChildren(
      ...(meta
        ? [h("img", { class: "album-preview-image", src: sizedImage(meta.imageUrl, 400), alt: meta.title }), h("div", { class: "album-preview-title" }, meta.title), h("div", { class: "album-preview-description" }, `${meta.date} · ${meta.description}`)]
        : [h("div", { class: "form-error" }, answer.error)]),
    );
  };
  const data = await dialog("Add New Album", [field("Google Photos Album URL", url), preview, field("Crew", crewInput([])), crewList(), field("Location (optional)", input("location", { list: "location-names" })), locationList()]);
  if (data === null) return;
  if (meta === null || meta.url !== url.value) {
    const answer = await api("meta", { url: url.value });
    if (!answer.ok) return toast(answer.error, "error");
    meta = answer.meta;
  }
  const album = { url: meta.url, title: meta.title, description: meta.description, date: meta.date, dateIso: meta.dateIso, imageUrl: meta.imageUrl, location: data.get("location").trim() || null, crew: names(data.get("crew")) };
  try {
    await albums.add(album, { id: await rowId("album", album.url) });
  } catch (error) {
    return toast(error.status === 409 ? "This album is already in the list." : error.message, "error");
  }
  report({ type: "album_created", title: album.title, url: album.url, crew: album.crew, imageUrl: album.imageUrl });
  toast(`Added ${album.title}.`);
}

async function editAlbum(row) {
  const remove = h("button", { type: "button", class: "btn btn-secondary" }, "🗑️ Delete");
  const form = dialog(`Edit ${row.data.title}`, [field("Crew", crewInput(row.data.crew)), crewList(), field("Location", input("location", { value: row.data.location ?? "", list: "location-names" })), locationList()], { extra: [remove] });
  remove.onclick = async () => {
    remove.closest("dialog").close();
    if (!confirm(`Delete the album ${row.data.title}?`)) return;
    await albums.delete(row.id).catch((error) => toast(error.message, "error"));
  };
  const data = await form;
  if (data === null) return;
  try {
    await albums.patch(row.id, { crew: names(data.get("crew")), location: data.get("location").trim() || null }, { ifVersion: row.version });
  } catch (error) {
    toast(error.status === 409 ? "Someone changed this album meanwhile; try again." : error.message, "error");
  }
}

watch([albums, crew], render);
