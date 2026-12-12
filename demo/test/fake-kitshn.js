// An in-memory Active Site with the rules that the demo relies on (packages/edge/src/v3/shared/site-router.ts of
// kitshn): rows with versions and authors, RFC 7396 patches, update and delete for the author or `control`, shared
// and personal keys, the state document (scope "state"), uploads and hooks. `sdkOf` gives it the surface of /_kitshn/sdk.js for demo/test/api.test.js.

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
  const listeners = new Set();
  const calls = [];
  let sequence = 0;

  const table = (name) => {
    if (!collections.has(name)) collections.set(name, new Map());
    return collections.get(name);
  };
  for (const [name, list] of Object.entries(rows)) for (const row of list) table(name).set(row.id, { version: 1, createdBy: null, createdAt: now(), updatedAt: now(), ...row });

  const emit = (message) => listeners.forEach((listener) => listener(message));
  const need = (level) => {
    if (!me.signedIn) throw new KitshnError(401, "Sign in", "sign-in");
    if (level === "use" && !me.canUse) throw new KitshnError(403, "This needs use on the site.", "refused");
    if (level === "control" && !me.canControl) throw new KitshnError(403, "This needs control on the site.", "refused");
  };
  const owned = (row) => {
    if (!me.canControl && row.createdBy !== me.principalId) throw new KitshnError(403, "Only the author or control.", "refused");
  };

  const site = {
    me: () => ({ ...me }),
    calls,
    listen(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    list(name, { limit = 50, cursor = null } = {}) {
      const all = [...table(name).values()].sort((a, b) => a.createdAt - b.createdAt);
      const start = cursor ? Number(cursor) : 0;
      return { rows: all.slice(start, start + Math.min(limit, 200)), cursor: start + limit < all.length ? String(start + limit) : null };
    },
    get(name, id) {
      const row = table(name).get(id);
      if (!row) throw new KitshnError(404, `No row ${id}.`, "not-found");
      return row;
    },
    add(name, data, id) {
      need("use");
      const rowId = id ?? `r${++sequence}`;
      if (table(name).has(rowId)) throw new KitshnError(409, "The row exists.", "conflict");
      const row = { collection: name, id: rowId, data, version: 1, createdBy: me.principalId, createdAt: now() + sequence++, updatedAt: now() };
      table(name).set(rowId, row);
      emit({ type: "row", collection: name, id: rowId, action: "create", row });
      return row;
    },
    patch(name, id, change) {
      need("use");
      const row = site.get(name, id);
      owned(row);
      const next = { ...row, data: mergePatch(row.data, change), version: row.version + 1, updatedAt: now() };
      table(name).set(id, next);
      emit({ type: "row", collection: name, id, action: "update", row: next });
      return next;
    },
    delete(name, id) {
      need("use");
      owned(site.get(name, id));
      table(name).delete(id);
      emit({ type: "row", collection: name, id, action: "delete", row: null });
      return null;
    },
    kvKey: (key, scope) => (scope === "me" ? `me:${me.principalId}:${key}` : `${scope ?? "shared"}:${key}`),
    kvGet(key, scope) {
      if (scope === "me") need("use");
      return kv.get(site.kvKey(key, scope)) ?? { value: null, version: 0 };
    },
    kvPatch(key, change, scope) {
      need("use");
      const current = kv.get(site.kvKey(key, scope));
      const entry = { value: mergePatch(current?.value, change), version: (current?.version ?? 0) + 1 };
      kv.set(site.kvKey(key, scope), entry);
      return entry;
    },
    upload(bytes, contentType, filename) {
      need("use");
      const id = `u${++sequence}`;
      uploads.set(id, { bytes, contentType, filename, createdBy: me.principalId });
      return { id, url: `/_kitshn/uploads/${id}`, filename, contentType, sizeBytes: bytes.byteLength ?? bytes.size ?? 0, createdBy: me.principalId, createdAt: now() };
    },
    uploads,
    deleteUpload(id) {
      need("use");
      uploads.delete(id);
      return null;
    },
    hook(name, payload) {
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
      subscribe: (cb) => site.listen((message) => (message.type === "row" && message.collection === name ? cb(message) : 0)),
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
