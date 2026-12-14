import { describe, expect, it } from "vitest";
import { createApi } from "../shim/api.js";
import { samples } from "../shim/sample.js";
import { rowId } from "../shim/model.js";
import { createSite, sdkOf } from "./fake-kitshn.js";

const NOW = Date.parse("2025-10-01T12:00:00Z");
const ADMIN = { signedIn: true, principalId: "p-admin", name: "Yarden Z", canUse: true, canControl: true };
const MEMBER = { signedIn: true, principalId: "p-bo", name: "Bo Cohen", canUse: true, canControl: false };
const META = { title: "Crag day", description: "Fun", imageUrl: "https://lh3.googleusercontent.com/cover", url: "https://photos.app.goo.gl/new1", date: "Sep 27, 2025", dateIso: "2025-09-27" };
const delivered = (body) => ({ status: "delivered", upstreamStatus: 200, body: JSON.stringify(body) });

/** Synthetic saved rows plus optional bundled samples. */
function setup(me = ADMIN, fixtures) {
  const row = (id, data) => ({ id, data, createdBy: "p-admin" });
  const site = createSite({
    me,
    now: () => NOW,
    rows: {
      albums: [row("album-1", { url: "https://photos.app.goo.gl/a1", title: "Old day", description: "", date: "Jan 3, 2025", dateIso: "2025-01-03", imageUrl: "https://lh3.googleusercontent.com/a1", location: "Ein Prat", crew: ["Ari"] })],
      crew: [row("crew-1", { name: "Ari", homeLocations: ["Tel Aviv"], skills: [{ name: "Lead", learnedIn: null }, "Belay"], achievements: [], tags: [], imageUrl: "/seed/images/climber/ari.webp", uploadId: null })],
      memes: [row("meme-1", { imageUrl: "/seed/images/meme/m.png", uploadId: null, creator: "", importedFrom: "m1" })],
      locations: [row("location-1", { name: "Ein Prat", description: "Shady", approach: "", latitude: 31.8, longitude: 35.3, attributes: { Shade: "morning" } })],
    },
    hooks: {
      meta: ({ url }) => delivered({ ok: true, meta: { ...META, url } }),
      push: ({ action }) => delivered(action === "key" ? { ok: true, publicKey: "BPublic" } : { ok: true, subscribed: true }),
      notify: () => ({ deliveryId: "d1", status: "queued" }),
      broadcast: () => ({ deliveryId: "d2", status: "queued" }),
    },
  });
  const storage = new Map();
  let time = NOW;
  const env = {
    samples: fixtures,
    now: () => time,
    storage: { getItem: (k) => storage.get(k) ?? null, setItem: (k, v) => storage.set(k, v) },
    session: { getItem: () => null, setItem: () => {} },
    shrinkFace: async (file) => new File([file], "face.webp", { type: "image/webp" }),
  };
  const api = createApi(sdkOf(site), env);
  const call = async (method, path, body = null, headers = {}) => {
    const answer = await api.handle({ method, url: new URL(path, "https://demo.example"), headers: new Headers(headers), body });
    return { status: answer.status, body: answer.body, headers: answer.headers };
  };
  return { site, call, advance: ms => time += ms };
}

const form = (fields) => {
  const data = new FormData();
  for (const [key, value] of Object.entries(fields)) data.append(key, value);
  return data;
};
const png = () => new File([new Uint8Array([137, 80, 78, 71])], "face.png", { type: "image/png" });

describe("auth", () => {
  it("reads approval and revocation on the next auth check, without a visitor directory or preference writes", async () => {
    const me = { signedIn: false, principalId: null, canUse: false, canControl: false };
    const { site, call } = setup(me, samples);
    expect((await call("GET", "/api/auth/user")).body.authenticated).toBe(false);
    expect((await call("GET", "/api/crew")).body).toHaveLength(samples.crew.length);
    expect((await call("POST", "/api/locations", { name: "Elsewhere" })).status).toBe(401);
    expect((await call("GET", "/api/notifications/vapid-public-key")).status).toBe(401);
    Object.assign(me, MEMBER);
    expect((await call("GET", "/api/auth/user")).body.user.role).toBe("user");
    expect((await call("GET", "/api/crew")).body).toHaveLength(samples.crew.length + 1);
    await call("GET", "/api/user/preferences");
    expect(site.kvGet("preferences", "me").version).toBe(0);
    // The Access cookie still identifies the caller after the owner revokes use.
    me.canUse = false;
    expect((await call("GET", "/api/auth/user")).body.authenticated).toBe(false);
    expect((await call("GET", "/api/crew")).body).toHaveLength(samples.crew.length);
    expect(site.calls).toEqual([]);
  });

  it("serves only built-in samples to guests and keeps sample entries read-only", async () => {
    const guest = setup({ signedIn: false }, samples);
    for (const [path, name] of [["crew", "crew"], ["albums/enriched", "albums"], ["locations", "locations"], ["memes", "memes"]])
      expect((await guest.call("GET", "/api/" + path)).body).toHaveLength(samples[name].length);
    const { site, call } = setup(MEMBER, samples);
    expect((await call("DELETE", "/api/memes/" + samples.memes[0].id)).status).toBe(403);
    const name = samples.crew[0].data.name;
    expect((await call("POST", "/api/crew/edit", form({ original_name: name, name, image: png() }))).status).toBe(403);
    expect(site.uploads.size).toBe(0);
  });

  it("answers 401 to a write of a signed-out visitor, so static/js/api.js offers the sign-in", async () => {
    const { call } = setup({ signedIn: false });
    expect(await call("POST", "/api/crew/submit", form({ name: "Cy" }))).toMatchObject({ status: 401 });
    expect((await call("GET", "/api/auth/user")).body).toEqual({ authenticated: false, user: null });
  });
});

describe("crew", () => {
  it("adds a climber with a shrunk face upload and reports it", async () => {
    const { site, call } = setup(MEMBER);
    const answer = await call("POST", "/api/crew/submit", form({ name: "Cy Dee", skills: '["Lead"]', location: '["Haifa"]', achievements: "[]", image: png() }));
    expect(answer).toMatchObject({ status: 200, body: { success: true, crew_name: "Cy Dee" } });
    const row = site.get("crew", await rowId("crew", "Cy Dee"));
    expect(row.data).toMatchObject({ name: "Cy Dee", homeLocations: ["Haifa"], skills: [{ name: "Lead", learnedIn: null }], tags: [], imageUrl: expect.stringMatching(/^\/_kitshn\/uploads\//) });
    expect(site.uploads.get(row.data.uploadId).contentType).toBe("image/webp");
    expect(site.calls).toContainEqual({ hook: "notify", payload: { type: "crew_member_added", name: "Cy Dee" } });
    expect((await call("POST", "/api/crew/submit", form({ name: "Cy Dee" }))).status).toBe(409);
  });

  it("lists the crew in the shape of GET /api/crew", async () => {
    const { call } = setup();
    const [ari] = (await call("GET", "/api/crew")).body;
    expect(ari).toMatchObject({ name: "Ari", skills: ["Lead", "Belay"], climbs: 1, level: 4, face: "/images/climber/Ari/face", locations_visited: ["Ein Prat"] });
  });

  it("renames a climber everywhere and keeps what the edit form cannot show", async () => {
    const { site, call } = setup();
    const answer = await call("POST", "/api/crew/edit", form({ original_name: "Ari", name: "Ari Levi", skills: '["Lead"]', location: "[]", achievements: "[]" }));
    expect(answer.body).toMatchObject({ success: true, name_changed: true, previous_name: "Ari", image_updated: false });
    expect(site.get("crew", "crew-1").data.skills).toEqual([{ name: "Lead", learnedIn: null }]);
    expect(site.get("albums", "album-1").data.crew).toEqual(["Ari Levi"]);
  });

  it("refuses an edit of another member's climber with the 403 of the club app", async () => {
    const { call } = setup(MEMBER);
    const answer = await call("POST", "/api/crew/add-skills", { crew_name: "Ari", skills: ["Rappel"] });
    expect(answer).toMatchObject({ status: 403, body: { detail: expect.stringContaining("admin") } });
  });

  it("removes a deleted skill from every climber (delete_catalog_item)", async () => {
    const { site, call } = setup();
    await call("POST", "/api/skills", { name: "Rappel" });
    expect((await call("GET", "/api/skills")).body).toEqual(["Belay", "Lead", "Rappel"]);
    await call("DELETE", "/api/skills/Lead");
    expect(site.get("crew", "crew-1").data.skills).toEqual(["Belay"]);
    expect((await call("GET", "/api/skills")).body).toEqual(["Belay", "Rappel"]);
  });
});

describe("albums", () => {
  it("validates a URL, reads its preview through the meta hook, and knows albums it holds", async () => {
    const { call } = setup();
    expect((await call("GET", "/api/albums/validate-url?url=https://example.com")).body).toMatchObject({ valid: false });
    expect((await call("GET", `/api/albums/validate-url?url=${encodeURIComponent("https://photos.app.goo.gl/a1")}`)).body).toEqual({ valid: true, exists: true, title: "Old day" });
    expect((await call("GET", `/api/albums/validate-url?url=${encodeURIComponent("https://photos.app.goo.gl/new1")}`)).body).toEqual({ valid: true, exists: false, title: "Crag day", description: "Fun", imageUrl: META.imageUrl });
    expect((await call("GET", `/get-meta?url=${encodeURIComponent("https://photos.app.goo.gl/new1")}`)).body).toMatchObject({ title: "Crag day", imageUrl: META.imageUrl, date: META.date });
  });

  it("refuses a lesson on a sample before it creates the album, crew, location or face", async () => {
    const { call, site } = setup(MEMBER, samples);
    const name = samples.crew[0].data.name;
    await call("POST", "/api/upload-face", form({ file: png(), person_name: "Dana" }));
    const answer = await call("POST", "/api/albums/submit", {
      url: META.url, location: "New wall", crew: [name, "Dana"], new_people: [{ name: "Dana", temp_image_path: "/images/temp/Dana" }],
      learned: [{ name, skills: ["Test skill"] }],
    });
    expect(answer.status).toBe(403);
    expect(site.calls).toEqual([]);
    expect(site.uploads.size).toBe(0);
    for (const collection of ["crew", "locations", "albums"]) expect(site.list(collection).rows).toHaveLength(1);
  });

  it("adds an album with a new person, their face and what the crew learned", async () => {
    const { site, call } = setup();
    expect((await call("POST", "/api/upload-face", form({ file: png(), person_name: "Dana" }))).body).toMatchObject({ success: true, temp_path: "/images/temp/Dana" });
    const answer = await call("POST", "/api/albums/submit", {
      url: "https://photos.app.goo.gl/new1",
      crew: ["Ari", "Dana"],
      location: "Nahal Me'arot",
      new_people: [{ name: "Dana", skills: ["Belay"], location: [], achievements: [], temp_image_path: "/images/temp/Dana" }],
      learned: [{ name: "Ari", skills: ["Lead", "Anchors"], achievements: ["First 7a"] }],
    });
    expect(answer.body).toEqual({
      success: true,
      message: "Album 'Crag day' added successfully!",
      album_url: "https://photos.app.goo.gl/new1",
      crew: ["Ari", "Dana"],
      created_climbers: ["Dana"],
      learned: { Ari: { skills: ["Anchors"], achievements: ["First 7a"] } },
    });
    const album = site.get("albums", await rowId("album", "https://photos.app.goo.gl/new1")).data;
    expect(album).toEqual({ url: "https://photos.app.goo.gl/new1", title: "Crag day", description: "Fun", date: "Sep 27, 2025", dateIso: "2025-09-27", imageUrl: META.imageUrl, location: "Nahal Me'arot", crew: ["Ari", "Dana"] });
    expect(site.get("crew", await rowId("crew", "Dana")).data.imageUrl).toMatch(/^\/_kitshn\/uploads\//);
    expect(site.get("crew", "crew-1").data.skills).toContainEqual({ name: "Anchors", learnedIn: "https://photos.app.goo.gl/new1" });
    expect(site.get("locations", await rowId("location", "Nahal Me'arot")).data.name).toBe("Nahal Me'arot");
    expect(site.calls.filter((c) => c.hook === "notify").map((c) => c.payload.type)).toEqual(["crew_member_added", "album_created"]);

    const [newest] = (await call("GET", "/api/albums/enriched")).body;
    expect(newest.metadata).toMatchObject({ title: "Crag day", date_iso: "2025-09-27", crew: [{ name: "Ari", is_new: false }, { name: "Dana", is_new: true }] });
    const ari = (await call("GET", "/api/crew")).body.find((c) => c.name === "Ari");
    expect(ari.skill_sources.Anchors).toEqual({ url: "https://photos.app.goo.gl/new1", title: "Crag day", date: "Sep 27, 2025" });
  });

  it("refuses every sample edit before a side effect, including for an administrator", async () => {
    const { site, call } = setup(ADMIN, samples);
    for (const { data: { url } } of samples.albums) {
      const body = { album_url: url, location: "New wall", crew: ["New person"], new_people: [{ name: "New person" }] };
      for (const result of [
        await call("POST", "/api/albums/edit-crew", body),
        await call("POST", "/api/albums/edit-metadata", body),
        await call("DELETE", "/api/albums/delete?album_url=" + encodeURIComponent(url)),
      ]) expect(result).toMatchObject({ status: 403, body: { detail: expect.stringContaining("Sample entries are read-only") } });
    }
    for (const { data: { name } } of samples.locations)
      expect((await call("DELETE", "/api/locations?name=" + encodeURIComponent(name))).status).toBe(403);
    expect(site.calls).toEqual([]);
    for (const name of Object.keys(samples)) expect(site.list(name).rows).toHaveLength(1);
  });

  it("creates a new location only after the combined edit succeeds", async () => {
    const { call, site } = setup(ADMIN, samples);
    const edit = crew => call("POST", "/api/albums/edit-crew", { album_url: "https://photos.app.goo.gl/a1", crew, location: "New wall" });
    expect((await edit(["Unknown"])).status).toBe(400);
    expect(site.list("locations").rows).toHaveLength(1);
    expect((await edit(["Ari"])).status).toBe(200);
    expect(site.get("albums", "album-1").data.location).toBe("New wall");
    expect(site.get("locations", await rowId("location", "New wall")).data.name).toBe("New wall");
  });

  it("counts a missing album, continues to the next and stops on a rate limit", async () => {
    const { site, call } = setup(ADMIN, samples);
    site.add("albums", { url: "https://photos.app.goo.gl/a2" });
    const hook = site.hook;
    site.hook = (name, payload) => payload.url.endsWith("/a1")
      ? delivered({ ok: false, status: 404 }) : hook(name, payload);
    const refresh = () => call("POST", "/api/admin/refresh-metadata");
    expect(await refresh()).toMatchObject({ status: 200, body: { errors: 1, updated: 1 } });
    let calls = 0;
    site.hook = () => {
      calls++;
      throw Object.assign(new Error("Slow down"), { status: 429 });
    };
    expect(await refresh()).toMatchObject({ status: 429 });
    expect(calls).toBe(1);
  });

  it("edits metadata with a new climb day and deletes", async () => {
    const { site, call } = setup();
    await call("POST", "/api/albums/edit-metadata", { album_url: "https://photos.app.goo.gl/a1", title: "Renamed", date: "Feb 2, 2025", location: "" });
    expect(site.get("albums", "album-1").data).toMatchObject({ title: "Renamed", date: "Feb 2, 2025", dateIso: "2025-02-02", location: "" });
    expect((await call("DELETE", `/api/albums/delete?album_url=${encodeURIComponent("https://photos.app.goo.gl/a1")}`)).body).toMatchObject({ success: true });
    expect((await call("GET", "/api/albums/enriched")).body).toEqual([]);
  });
});

describe("locations", () => {
  it("replaces the attributes of a location, removing the dropped ones", async () => {
    const { site, call } = setup();
    await call("PUT", "/api/locations/attributes?name=Ein%20Prat", { attributes: [{ key: "Kids", value: "yes" }, "Water"] });
    expect(site.get("locations", "location-1").data.attributes).toEqual({ Kids: "yes", Water: "" });
    const [loc] = (await call("GET", "/api/locations")).body;
    expect(loc).toMatchObject({ name: "Ein Prat", attributes: [{ key: "Kids", value: "yes" }, { key: "Water", value: "" }], owners: ["p-admin"] });
  });

  it("renames a location in its albums and refuses a delete that would orphan albums", async () => {
    const { site, call } = setup();
    await call("PUT", "/api/locations?name=Ein%20Prat", { new_name: "Ein Prat North", description: "", custom_markers: [{ emoji: "🅿️", lat: 31.9, lng: 35.2, primary: true }] });
    expect(site.get("albums", "album-1").data.location).toBe("Ein Prat North");
    expect(site.get("locations", "location-1").data).toMatchObject({ name: "Ein Prat North", latitude: 31.9, longitude: 35.2, description: "Shady" });
    const blocked = await call("DELETE", "/api/locations?name=Ein%20Prat%20North");
    expect(blocked).toMatchObject({ status: 409, body: { detail: { blocked_by_albums: 1 } } });
    expect((await call("DELETE", "/api/locations?name=Ein%20Prat%20North&force_clear=true")).body).toMatchObject({ success: true, affected_albums: 1 });
    expect(site.get("albums", "album-1").data.location).toBe("");
  });
});

describe("row cache", () => {
  it("reads its own changes immediately and picks up other member edits on expiry", async () => {
    const { site, call, advance } = setup();
    await call("GET", "/api/crew");
    await call("POST", "/api/crew/add-skills", { crew_name: "Ari", skills: ["Rappel"] });
    expect((await call("GET", "/api/crew")).body[0].skills).toContain("Rappel");
    site.patch("crew", "crew-1", { tags: ["route setter"] });
    advance(5001);
    expect((await call("GET", "/api/crew")).body[0].tags).toEqual(["route setter"]);
  });
});

describe("memes, preferences and admin", () => {
  it("uploads and deletes a meme", async () => {
    const { site, call } = setup(MEMBER);
    const { body } = await call("POST", "/api/memes/submit", form({ image: png() }));
    expect(body).toMatchObject({ success: true, meme_id: expect.any(String) });
    expect((await call("GET", "/api/memes")).body[0]).toEqual({ id: body.meme_id, creator_id: "p-bo", created_at: expect.any(String) });
    expect((await call("DELETE", "/api/memes/meme-1")).status).toBe(403);
    expect((await call("DELETE", `/api/memes/${body.meme_id}`)).body).toMatchObject({ success: true });
    expect(site.uploads.size).toBe(0);
  });

  it("keeps preferences in a personal key", async () => {
    const { site, call } = setup(MEMBER);
    expect((await call("GET", "/api/user/preferences/crew_sort")).body).toEqual({ preference_key: "crew_sort", preference_value: null, exists: false });
    await call("POST", "/api/user/preferences/crew_sort", { value: { sortKey: "level", sortDir: -1 } });
    expect(site.kvGet("preferences", "me").value).toEqual({ crew_sort: { sortKey: "level", sortDir: -1 } });
    expect((await call("GET", "/api/user/preferences/crew_sort")).body).toMatchObject({ exists: true, preference_value: { sortKey: "level" } });
  });

  it("opens the admin routes to control only, with live counts and an export that imports again", async () => {
    expect((await setup(MEMBER).call("GET", "/api/admin/stats")).status).toBe(403);
    const { call } = setup(ADMIN, samples);
    expect((await call("GET", "/api/admin/stats")).body).toMatchObject({ users: { total: 1, admins: 1 }, resources: { albums: { total: 1, unowned: 0 }, crew_members: { total: 1 } } });
    const resources = (await call("GET", "/api/admin/resources/all")).body;
    expect(resources).toMatchObject({ total: 3, albums: 1, crew_members: 1, locations: 1 });
    expect(resources.resources[0].owners).toEqual([{ id: "p-admin", name: "Yarden Z", email: "", picture: "/api/profile-picture/p-admin" }]);
    expect((await call("GET", "/api/admin/resources/unowned")).body).toEqual({ resources: [], total: 0 });
    const exported = await call("GET", "/api/admin/export");
    for (const name of Object.keys(samples)) expect(exported.body[name]).toHaveLength(1);
    expect(JSON.stringify(exported.body)).not.toContain("/sample/");
    expect(exported.headers["content-disposition"]).toMatch(/attachment; filename="climbing-demo-2025-10-01\.json"/);
    expect(exported.body).toMatchObject({ version: 1, albums: [{ url: "https://photos.app.goo.gl/a1" }] });
  });

  it("sends an announcement through the broadcast hook", async () => {
    const { site, call } = setup();
    expect((await call("POST", "/api/notifications/admin/broadcast", { title: "Hi", body: "Crag on Friday" })).body).toMatchObject({ success: true });
    expect(site.calls).toContainEqual({ hook: "broadcast", payload: { title: "Hi", body: "Crag on Friday" } });
    const send = target_users => call("POST", "/api/admin/notifications/system", { title: "Hello", body: "News", target_users });
    expect((await send([])).status).toBe(400);
    expect(site.calls).toHaveLength(1);
    expect((await send(["p-bo"])).status).toBe(200);
    expect(site.calls.at(-1)).toEqual({ hook: "broadcast", payload: { title: "Hello", body: "News", recipients: ["p-bo"] } });
  });

  it("subscribes this device through the push hook", async () => {
    const { site, call } = setup(MEMBER);
    expect((await call("GET", "/api/notifications/vapid-public-key")).body).toEqual({ publicKey: "BPublic" });
    const subscription = { endpoint: "https://push.example/abc", keys: { p256dh: "k", auth: "a" } };
    const answer = await call("POST", "/api/notifications/subscribe", { subscription, deviceInfo: { browserName: "Chrome", platform: "MacIntel" } }, { "X-Device-ID": "device-123456789012345" });
    expect(answer.body).toMatchObject({ success: true, device_id: "device-12345678..." });
    expect(site.calls.at(-1).payload).toMatchObject({ action: "subscribe", deviceId: "device-123456789012345", preferences: { album_created: true } });
    expect((await call("GET", "/api/notifications/devices")).body).toMatchObject({ count: 1, devices: [{ browser_name: "Chrome", endpoint_domain: "push.example" }] });
  });

  it("answers an unknown route with FastAPI's 404", async () => {
    expect(await setup().call("GET", "/api/nothing")).toMatchObject({ status: 404, body: { detail: "Not Found" } });
  });
});
