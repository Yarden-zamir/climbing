// What every page of the demo shares: the kitshn client, the nav, small DOM helpers, image shrinking and push.
import kitshn from "/_kitshn/sdk.js";

export { kitshn };

const PAGES = [
  ["/crew/", "Crew"],
  ["/", "Albums"],
  ["/locations/", "Locations"],
  ["/memes/", "Memes"],
];

/** The caller: `canUse` adds and edits own rows, `canControl` is the club admin. */
export const me = await kitshn.me();

/** Whether `key` is a writable property of the element (`input.list` is read-only: it goes in as an attribute). */
function hasSetter(node, key) {
  for (let proto = Object.getPrototypeOf(node); proto !== null; proto = Object.getPrototypeOf(proto)) {
    const descriptor = Object.getOwnPropertyDescriptor(proto, key);
    if (descriptor) return descriptor.set !== undefined || descriptor.writable === true;
  }
  return false;
}

/** An element with properties and children; strings become text, never HTML. */
export function h(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (value === undefined || value === null || value === false) continue;
    if (key === "class") node.className = value;
    else if (key === "dataset") Object.assign(node.dataset, value);
    else if (key.startsWith("on")) node.addEventListener(key.slice(2), value);
    else if (hasSetter(node, key)) node[key] = value;
    else node.setAttribute(key, value === true ? "" : String(value));
  }
  node.append(...children.flat().filter((child) => child !== null && child !== undefined && child !== false));
  return node;
}

export function toast(message, kind = "info") {
  const note = h("div", { class: `demo-toast ${kind}`, role: "status" }, message);
  document.body.append(note);
  setTimeout(() => note.remove(), 4000);
}

/** Every row of a collection, page by page (a list answers at most 200). */
export async function listAll(collection, opts = {}) {
  const rows = [];
  let cursor = null;
  do {
    const page = await collection.list({ ...opts, limit: 200, ...(cursor ? { cursor } : {}) });
    rows.push(...page.rows);
    cursor = page.cursor;
  } while (cursor);
  return rows;
}

/** Calls `render` now and after each change of the collections, at most once per frame. */
export function watch(collections, render) {
  let queued = false;
  const again = () => {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => {
      queued = false;
      render().catch((error) => toast(error.message, "error"));
    });
  };
  for (const collection of collections) collection.subscribe(again);
  again();
}

/** A modal dialog with a form; resolves with the FormData on submit, or null on cancel. */
export function dialog(title, fields, { submit = "Save", extra = [] } = {}) {
  return new Promise((resolve) => {
    const form = h("form", { method: "dialog", class: "demo-form" }, h("h2", {}, title), ...fields);
    const cancel = h("button", { type: "button", class: "btn btn-secondary" }, "Cancel");
    form.append(h("div", { class: "demo-actions" }, ...extra, cancel, h("button", { class: "submit-btn", value: "submit" }, submit)));
    const modal = h("dialog", { class: "demo-dialog" }, form);
    cancel.onclick = () => modal.close();
    modal.addEventListener("close", () => {
      modal.remove();
      resolve(modal.returnValue === "submit" ? new FormData(form) : null);
    });
    document.body.append(modal);
    modal.showModal();
  });
}

export const field = (label, input) => h("label", { class: "form-group" }, h("span", { class: "form-label" }, label), input);
export const input = (name, props = {}) => h("input", { name, class: "form-input", ...props });

/** A face for the crew table: 256 px WebP, as shrink_image in utils/images.py, made in the browser before upload. */
export async function shrinkImage(file, maxSide = 256, quality = 0.82) {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
  const canvas = h("canvas", { width: Math.round(bitmap.width * scale), height: Math.round(bitmap.height * scale) });
  canvas.getContext("2d").drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/webp", quality));
  return new File([blob], file.name.replace(/\.[^.]+$/, "") + ".webp", { type: blob.type });
}

/** One call of a sync hook of the demo Worker; its answer is `{ ok, ... }` (demo/worker/src/index.ts). */
export async function api(hook, payload) {
  let result;
  try {
    result = await kitshn.hook(hook, payload);
  } catch (error) {
    // 404: no hook yet (DEMO_API_CARD in kitshn.recipe.ts). Else the Worker is down or refused.
    return { ok: false, error: error.status === 404 ? "The demo API is not connected yet (demo/README.md)." : `The demo API is not reachable (${error.status ?? "offline"}).` };
  }
  try {
    return JSON.parse(result.body);
  } catch {
    return { ok: false, error: "The demo API gave no JSON." };
  }
}

/** Tells the Worker of an event so it pushes it to every device; best effort, as the background task of the club app. */
export function report(event) {
  kitshn.hook("notify", event).catch((error) => console.warn("No push for this event:", error.message));
}

// ── Push on this device ──────────────────────────────────────────────────────

const PREFERENCES = [
  ["album_created", "New albums"],
  ["crew_member_added", "New crew members"],
  ["meme_uploaded", "New memes"],
  ["system_announcements", "Announcements"],
];

function deviceId() {
  try {
    let id = localStorage.getItem("demo_device_id");
    if (!id) localStorage.setItem("demo_device_id", (id = crypto.randomUUID()));
    return id;
  } catch {
    return crypto.randomUUID();
  }
}

const fromBase64Url = (text) =>
  Uint8Array.from(atob(text.replaceAll("-", "+").replaceAll("_", "/") + "=".repeat((4 - (text.length % 4)) % 4)), (c) => c.charCodeAt(0));

async function currentSubscription() {
  const registration = await navigator.serviceWorker.getRegistration("/");
  return registration ? registration.pushManager.getSubscription() : null;
}

async function openPushSettings() {
  if (!("serviceWorker" in navigator) || !("PushManager" in window)) return toast("This browser has no Web Push.", "error");
  const existing = await currentSubscription();
  const status = existing ? await api("push", { action: "status", endpoint: existing.endpoint }) : null;
  const saved = status?.ok && status.subscribed ? status.preferences : null;
  const boxes = PREFERENCES.map(([key, label]) =>
    h("label", { class: "demo-check" }, h("input", { type: "checkbox", name: key, checked: saved ? saved[key] : true }), label),
  );
  const off = h("button", { type: "button", class: "btn btn-secondary", hidden: !saved }, "Turn off");
  const form = dialog("Notifications on this device", [h("p", {}, saved ? "This device gets notifications." : "Get a notification when the club adds something."), ...boxes], {
    submit: saved ? "Save" : "Turn on",
    extra: [off],
  });
  off.onclick = async () => {
    const subscription = await currentSubscription();
    if (subscription) {
      await api("push", { action: "unsubscribe", endpoint: subscription.endpoint });
      await subscription.unsubscribe();
    }
    off.closest("dialog").close();
    toast("Notifications are off on this device.");
  };
  const data = await form;
  if (data === null) return;
  // Ask first, while the click still counts as the user's: some browsers refuse a prompt after a network call.
  if ((await Notification.requestPermission()) !== "granted") return toast("The browser did not allow notifications.", "error");
  const key = await api("push", { action: "key" });
  if (!key.ok) return toast(key.error, "error");
  const registration = await navigator.serviceWorker.register("/sw.js");
  await navigator.serviceWorker.ready;
  const subscription =
    (await registration.pushManager.getSubscription()) ??
    (await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: fromBase64Url(key.publicKey) }));
  const preferences = Object.fromEntries(PREFERENCES.map(([name]) => [name, data.get(name) === "on"]));
  const saved2 = await api("push", { action: "subscribe", subscription: subscription.toJSON(), deviceId: deviceId(), preferences });
  toast(saved2.ok ? "Notifications are on." : saved2.error, saved2.ok ? "info" : "error");
}

// ── Nav ──────────────────────────────────────────────────────────────────────

export function renderNav() {
  const nav = document.querySelector("nav");
  // kitshn serves /crew and /crew/ from crew/index.html; the nav names each page by its folder.
  const path = location.pathname.replace(/index\.html$/, "");
  const here = path.endsWith("/") ? path : `${path}/`;
  for (const [href, label] of PAGES) nav.append(h("a", { href, class: href === here ? "active" : undefined }, label));
  if (me.canControl) nav.append(h("a", { href: "/admin/", class: here === "/admin/" ? "active" : undefined }, "Admin"));
  const slot = h("span", { class: "demo-user" });
  if (me.signedIn) {
    slot.append(
      h("button", { class: "demo-bell", title: "Notifications on this device", onclick: () => openPushSettings().catch((e) => toast(e.message, "error")) }, "🔔"),
      h("span", { class: "demo-name", title: me.canUse ? "Member" : "Reader" }, me.name ?? "Signed in"),
      h("button", { class: "btn btn-secondary", onclick: () => kitshn.logout() }, "Sign out"),
    );
  } else slot.append(h("button", { class: "btn btn-primary", onclick: () => kitshn.login() }, "Sign in"));
  nav.append(slot);
}

renderNav();
