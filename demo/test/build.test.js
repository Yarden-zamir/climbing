import { mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { build, dropApiPreloads, pageRoutes, routeFile } from "../build-site.mjs";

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

  it("serves each page of static/ unchanged at its clean path, with the shim as the first thing in <head>", async () => {
    // Unchanged but for the shim, the admin import card, asset versions and preloads of /api/ (which skip the shim).
    for (const [path, file] of [...routes, ["/admin-notifications", "admin-notifications.html"]]) {
      const page = await read(routeFile(path));
      expect(page).toMatch(/<head>\s*<script src="\/demo\/shim\.js"><\/script>/);
      const original = await readFile(new URL(`static/${file}`, ROOT), "utf8");
      const unversioned = (html) => html.replace(/\?v=[0-9a-f]+"/g, '"');
      expect(unversioned(page).replace(/\s*<script src="\/demo\/shim\.js"><\/script>/, "").replace(/\s*<script type="module" src="\/demo\/admin-import\.js"><\/script>/, "")).toBe(dropApiPreloads(original));
    }
    expect(await read("admin/index.html")).toContain('<script type="module" src="/demo/admin-import.js"></script>');
    expect(await read("static/albums.html")).toContain('<script src="/demo/shim.js"></script>');
    expect(await read("albums/index.html")).not.toContain('href="/api/');
    expect(await read("locations/index.html")).toMatch(/<link rel="preload" href="\/static\/js\/auth\.js\?v=([0-9a-f]{10})" as="script">[\s\S]*src="\/static\/js\/auth\.js\?v=\1"/);
  });

  it("versions styles.css and the scripts by content, as inject_css_version does", async () => {
    const page = await read("albums/index.html");
    expect(page).toMatch(/href="\/static\/css\/styles\.css\?v=[0-9a-f]{10}"/);
    expect(page).toMatch(/src="\/static\/js\/pages\/albums\.js\?v=[0-9a-f]{10}"/);
  });

  it("copies static/, the shim, the service worker, the favicon and the sign-in pages", async () => {
    const files = await readdir(out, { recursive: true });
    for (const file of ["static/css/styles.css", "static/js/locations.js", "static/emoji/emoji.json", "static/icons/waze.svg", "static/knowledge-full.webp", "static/manifest.json", "demo/shim.js", "demo/shim/api.js", "demo/shim/model.js", "demo/admin-import.js", "sw.js", "favicon.ico", "auth/login/index.html", "auth/logout/index.html", "docs/index.html"])
      expect(files).toContain(file);
    // The demo's service worker caches nothing, so no /api/ or /_kitshn/ answer outlives a deploy or a sign-out.
    const sw = await read("sw.js");
    expect(sw).not.toMatch(/addEventListener\("fetch"/);
    expect(sw).toMatch(/addEventListener\("push"/);
  });
});
