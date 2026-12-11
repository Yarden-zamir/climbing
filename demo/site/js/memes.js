// The Memes page: static/js/memes.js and routes/memes.py over the `memes` collection and the site's uploads.
import { h, kitshn, listAll, me, report, toast, watch } from "./app.js";

const memes = kitshn.collection("memes");
const container = document.querySelector("#memes-container");

function card(row) {
  const meme = row.data;
  const mine = me.canControl || (me.canUse && row.createdBy === me.principalId);
  return h(
    "div",
    { class: "meme-card", dataset: { memeId: row.id } },
    h("div", { class: "meme-image-container" }, h("img", { src: meme.imageUrl, alt: "Climbing meme", loading: "lazy" })),
    h(
      "div",
      { class: "meme-meta" },
      h("span", { class: "meme-date" }, new Date(row.createdAt).toLocaleDateString(), meme.creator ? ` · ${meme.creator}` : ""),
      mine ? h("button", { class: "demo-edit inline", title: "Delete", onclick: () => remove(row) }, "🗑️") : null,
    ),
  );
}

async function render() {
  const rows = await listAll(memes, { sort: "createdAt", dir: "desc" });
  container.replaceChildren(...(rows.length ? rows.map(card) : [h("div", { class: "empty-state" }, "No memes yet.")]));
}

async function upload(files) {
  for (const file of files) {
    try {
      const uploaded = await kitshn.upload(file);
      const row = await memes.add({ imageUrl: uploaded.url, uploadId: uploaded.id, creator: me.name ?? "" });
      report({ type: "meme_uploaded", memeId: row.id });
    } catch (error) {
      toast(`${file.name}: ${error.message}`, "error");
    }
  }
}

async function remove(row) {
  if (!confirm("Delete this meme?")) return;
  try {
    await memes.delete(row.id);
    if (row.data.uploadId) await kitshn.deleteUpload(row.data.uploadId);
  } catch (error) {
    toast(error.message, "error");
  }
}

if (me.canUse) {
  const picker = h("input", { type: "file", accept: "image/*", multiple: true, hidden: true, onchange: (e) => upload([...e.target.files]).finally(() => (e.target.value = "")) });
  document.querySelector("#toolbar").append(picker, h("button", { class: "submit-btn", onclick: () => picker.click() }, "➕ Upload memes"));
}
watch([memes], render);
