import { mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import { runInNewContext } from "node:vm";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { samples } from "../shim/sample.js";
import { addPageScripts, build, dropApiPreloads, pageRoutes, routeFile } from "../build-site.mjs";

const ROOT = new URL("../../", import.meta.url);
let out;
let routes;

beforeAll(async () => {
  out = await mkdtemp(join(tmpdir(), "climbing-demo-"));
  routes = await build(out);
});
afterAll(() => rm(out, { recursive: true, force: true }));

const read = (file) => readFile(join(out, file), "utf8");

describe("demo/build-site.mjs", () => {
  it("reads every page route of main.py", async () => {
    const main = await readFile(new URL("main.py", ROOT), "utf8");
    expect(pageRoutes(main)).toEqual(routes);
    expect(Object.fromEntries(routes)).toEqual({
      "/": "crew.html",
      "/albums": "albums.html",
      "/memes": "memes.html",
      "/locations": "locations.html",
      "/knowledge": "index.html",
      "/crew": "crew.html",
      "/privacy": "privacy.html",
      "/admin": "admin.html",
    });
  });

  it("serves each page of static/ at its clean path, with the shim as the first thing in <head>", async () => {
    // Unchanged but for the shim, the demo controls, asset versions and preloads of /api/ (which skip the shim).
    for (const [path, file] of [...routes, ["/admin-notifications", "admin-notifications.html"]]) {
      const page = await read(routeFile(path));
      expect(page).toMatch(/<head>\s*<script src="\/demo\/shim\.js"><\/script>/);
      const original = await readFile(new URL(`static/${file}`, ROOT), "utf8");
      const unversioned = (html) => html.replace(/\?v=[0-9a-f]+"/g, '"');
      expect(unversioned(page).replace(/\s*<script src="\/demo\/shim\.js"><\/script>/, "")).toBe(addPageScripts(dropApiPreloads(original), file));
    }
    expect(await read("admin/index.html")).toContain('id="requests"');
    expect(await read("static/js/auth.js")).toContain('button.textContent = "Sign in"');
    for (const [path] of routes.filter(([path]) => !["/admin", "/privacy"].includes(path)))
      expect(await read(routeFile(path))).toContain("Join the demo");
    expect(await read("static/js/pages/albums.js")).not.toContain("fetch('/api/locations'");
    expect(await read("static/js/pages/albums.js")).toContain("requestPayload.location = newLoc");
    expect(await read("privacy/index.html")).not.toMatch(/all uploads are public|Onion Climbing/i);
    expect(await read("privacy/index.html")).not.toContain("All Uploads Are Public");
    expect(await read("static/albums.html")).toContain('<script src="/demo/shim.js"></script>');
    expect(await read("albums/index.html")).not.toContain('href="/api/');
    expect(await read("locations/index.html")).toMatch(/<link rel="preload" href="\/static\/js\/auth\.js\?v=([0-9a-f]{10})" as="script">[\s\S]*src="\/static\/js\/auth\.js\?v=\1"/);
  });

  it("versions styles.css and the scripts by content, as inject_css_version does", async () => {
    const page = await read("albums/index.html");
    expect(page).toMatch(/href="\/static\/css\/styles\.css\?v=[0-9a-f]{10}"/);
    expect(page).toMatch(/src="\/static\/js\/pages\/albums\.js\?v=[0-9a-f]{10}"/);
  });

  it("loads a VAPID key only on the first explicit opt-in", async () => {
    const window = {};
    const context = { window, localStorage: { getItem: () => "test-device" }, navigator: { onLine: true }, console: { log() {}, error() {} } };
    runInNewContext(await read("static/js/notifications.js"), context);
    const manager = window.notificationsManager;
    expect(manager.vapidPublicKey).toBeNull();
    window.pwaManager = { isPWAInstalled: () => true };
    const calls = [];
    manager.isSupported = true;
    manager.registration = { pushManager: { getSubscription: async () => null, subscribe: async () => { calls.push("subscribe"); return {}; } } };
    manager.requestPermission = async () => { calls.push("permission"); };
    manager.getVapidPublicKey = async () => { calls.push("key"); manager.vapidPublicKey = "fixture"; };
    manager.urlBase64ToUint8Array = () => new Uint8Array();
    manager.sendSubscriptionToServer = async () => { calls.push("save"); };
    await manager.enableNotifications();
    expect(calls).toEqual(["permission", "key", "subscribe", "save"]);
  });

  it("copies static/, the shim, the service worker, the favicon and the sign-in pages", async () => {
    const files = await readdir(out, { recursive: true });
    for (const file of ["static/css/styles.css", "static/js/locations.js", "static/emoji/emoji.json", "static/icons/waze.svg", "static/knowledge-full.webp", "static/manifest.json", "demo/shim.js", "demo/shim/api.js", "demo/shim/model.js", "demo/access.js", "join/index.html", "auth/return/index.html", "sw.js", "favicon.ico", "auth/login/index.html", "auth/logout/index.html", "docs/index.html"])
      expect(files).toContain(file);
    // The demo's service worker caches nothing, so no /api/ or /_kitshn/ answer outlives a deploy or a sign-out.
    expect(files.filter(file => file.startsWith("static/photos") || file.includes("admin-import") || file.startsWith("seed/"))).toEqual([]);
    for (const row of [...samples.crew, ...samples.albums, ...samples.memes]) {
      expect(row.data.imageUrl).toMatch(/^\/sample\//);
      expect(await read(row.data.imageUrl.slice(1))).toContain("<svg ");
    }
    const sw = await read("sw.js");
    expect(sw).not.toMatch(/addEventListener\("fetch"/);
    expect(sw).toMatch(/addEventListener\("push"/);
  });
});
