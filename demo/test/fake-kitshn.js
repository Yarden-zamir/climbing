// Model the rules of the deployed recipe. The local Kitshn preview omits Access and hook delivery.
import { demoData, demoHooks } from "../site.recipe.ts";

const targets = demoHooks("worker");

export class KitshnError extends Error {
  constructor(status, message, code = "http") {
    super(message);
    this.status = status;
    this.code = code;
  }
}

const isObject = (value) => typeof value === "object" && value !== null && !Array.isArray(value);
export function mergePatch(target, patch) {
  if (!isObject(patch)) return patch;
  const out = { ...(isObject(target) ? target : {}) };
  for (const [key, value] of Object.entries(patch)) {
    if (value === null) delete out[key];
    else out[key] = mergePatch(out[key], value);
  }
  return out;
}

/**
 * @param me     what /_kitshn/me answers (signedIn, principalId, name, canUse, canControl)
 * @param hooks  `{ name: (payload) => answer }`; a sync hook answers `{ status: "delivered", body: JSON text }`
 */
export function createSite({ me, rows = {}, hooks = {}, now = () => Date.now() }) {
  const collections = new Map();
  const kv = new Map();
  const uploads = new Map();
  const calls = [];
  let sequence = 0;

  const table = (name) => {
    if (!collections.has(name)) collections.set(name, new Map());
    return collections.get(name);
  };
  for (const [name, list] of Object.entries(rows)) for (const row of list) table(name).set(row.id, { version: 1, createdBy: null, createdAt: now(), updatedAt: now(), ...row });

  const need = (rule, row) => {
    if (rule === "view") return;
    if (!me.signedIn || !me.principalId) throw new KitshnError(401, "Sign in", "sign-in");
    if (rule === "use" && (me.canUse || me.canControl)) return;
    if (rule === "control" && me.canControl) return;
    if (rule === "author | control" && (me.canControl || row?.createdBy === me.principalId)) return;
    throw new KitshnError(403, "Access refused.", "refused");
  };
  const rules = name => {
    const collection = demoData.collections[name];
    if (!collection) throw new KitshnError(404, "Unknown collection", "not-found");
    return collection.rules;
  };

  const site = {
    me: () => ({ ...me }),
    calls,
    list(name, { limit = 50, cursor = null } = {}) {
      need(rules(name).read);
      const all = [...table(name).values()].sort((a, b) => a.createdAt - b.createdAt);
      const start = cursor ? Number(cursor) : 0;
      return { rows: all.slice(start, start + Math.min(limit, 200)), cursor: start + limit < all.length ? String(start + limit) : null };
    },
    get(name, id) {
      need(rules(name).read);
      const row = table(name).get(id);
      if (!row) throw new KitshnError(404, `No row ${id}.`, "not-found");
      return row;
    },
    add(name, data, id) {
      need(rules(name).create);
      const rowId = id ?? `r${++sequence}`;
      if (table(name).has(rowId)) throw new KitshnError(409, "The row exists.", "conflict");
      const row = { collection: name, id: rowId, data, version: 1, createdBy: me.principalId ?? null, createdAt: now() + sequence++, updatedAt: now() };
      table(name).set(rowId, row);
      return row;
    },
    patch(name, id, change) {
      const row = table(name).get(id);
      need(rules(name).update, row);
      if (!row) throw new KitshnError(404, "No such row");
      const next = { ...row, data: mergePatch(row.data, change), version: row.version + 1, updatedAt: now() };
      table(name).set(id, next);
      return next;
    },
    delete(name, id) {
      const row = table(name).get(id);
      need(rules(name).delete, row);
      if (!row) throw new KitshnError(404, "No such row");
      table(name).delete(id);
      return null;
    },
    kvKey: (key, scope) => (scope === "me" ? `me:${me.principalId}:${key}` : `${scope ?? "shared"}:${key}`),
    kvGet(key, scope) {
      if (scope === "state") throw new KitshnError(404, "State disabled");
      if (scope === "me") need("use");
      return kv.get(site.kvKey(key, scope)) ?? { value: null, version: 0 };
    },
    kvPatch(key, change, scope) {
      need("use");
      if (scope === "state") throw new KitshnError(404, "State disabled");
      const current = kv.get(site.kvKey(key, scope));
      const entry = { value: mergePatch(current?.value, change), version: (current?.version ?? 0) + 1 };
      kv.set(site.kvKey(key, scope), entry);
      return entry;
    },
    upload(bytes, contentType, filename) {
      need(demoData.uploads.create);
      const id = `u${++sequence}`;
      uploads.set(id, { bytes, contentType, filename, createdBy: me.principalId });
      return { id, url: `/_kitshn/uploads/${id}`, filename, contentType, sizeBytes: bytes.byteLength ?? bytes.size ?? 0, createdBy: me.principalId, createdAt: now() };
    },
    uploads,
    deleteUpload(id) {
      need(demoData.uploads.delete, uploads.get(id));
      uploads.delete(id);
      return null;
    },
    hook(name, payload) {
      need(targets[name]?.level ?? "use");
      calls.push({ hook: name, payload });
      const run = hooks[name];
      if (!run) throw new KitshnError(404, `This site has no hook ${name}.`, "not-found");
      return run(payload);
    },
  };
  return site;
}

/** The surface of /_kitshn/sdk.js over a fake site; every call is async, as over HTTP. */
export function sdkOf(site) {
  const later = (run) => Promise.resolve().then(run);
  return {
    me: () => later(() => site.me()),
    collection: (name) => ({
      list: (opts) => later(() => site.list(name, opts)),
      get: (id) => later(() => site.get(name, id)),
      add: (data, opts) => later(() => site.add(name, data, opts?.id)),
      patch: (id, change) => later(() => site.patch(name, id, change)),
      delete: (id) => later(() => site.delete(name, id)),
    }),
    state: () => ({
      get: () => later(() => site.kvGet("state", "state")),
      patch: (change) => later(() => site.kvPatch("state", change, "state")),
    }),
    kv: (key, opts) => ({
      get: () => later(() => site.kvGet(key, opts?.scope)),
      patch: (change) => later(() => site.kvPatch(key, change, opts?.scope)),
    }),
    upload: (file) => later(async () => site.upload(new Uint8Array(await file.arrayBuffer()), file.type, file.name)),
    deleteUpload: (id) => later(() => site.deleteUpload(id)),
    hook: (name, payload) => later(() => site.hook(name, payload)),
  };
}
