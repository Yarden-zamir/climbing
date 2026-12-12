// Writes demo/dist, the files of the demo Active Site: the club app's own static/ frontend, unchanged, with
// demo/shim.js as the first script of every page so the pages run without the FastAPI server.
//   - every HTML route of main.py (`@app.get(...)` + `inject_css_version("static/<page>.html")`) at a clean path
//     (`/crew` serves crew/index.html), and each static/*.html at its /static/ path as the club app serves it;
//   - static/ as /static/, /sw.js (demo/sw.js), /favicon.ico, and the shim under /demo/;
//   - /auth/login and /auth/logout, which hand over to kitshn's sign-in, and /docs, which the token menu opens.
// kitshn deploy runs it through demo/build-site.sh (the `build` of the `demo` app).
import { createHash } from "node:crypto";
import { cp, mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const DIST = join(ROOT, "demo", "dist");
const SHIM_TAG = '<script src="/demo/shim.js"></script>';

/** The HTML routes of main.py: `[path, file in static/]`, as `@app.get("/x", response_class=HTMLResponse)` then `inject_css_version("static/x.html")`. */
export function pageRoutes(mainPy) {
  const routes = [];
  let path = null;
  for (const line of mainPy.split("\n")) {
    const route = line.match(/^@app\.get\("([^"]*)", response_class=HTMLResponse/);
    if (route) path = route[1];
    const page = line.match(/inject_css_version\("static\/([^"]+\.html)"\)/);
    if (page && path !== null) {
      routes.push([path, page[1]]);
      path = null;
    }
  }
  return routes;
}

/** The file of a clean route: `/` is index.html, `/crew` is crew/index.html. */
export const routeFile = (path) => (path === "/" ? "index.html" : `${path.slice(1)}/index.html`);

/** The page with the shim as the very first element of <head>, before every inline script. */
export function injectShim(html) {
  const head = html.match(/<head[^>]*>/i);
  if (!head) throw new Error("A page of static/ has no <head>.");
  const at = head.index + head[0].length;
  return `${html.slice(0, at)}\n\t${SHIM_TAG}${html.slice(at)}`;
}

/**
 * inject_css_version of utils/metadata_parser.py: `?v=` on styles.css and each /static/js/ script, from its content.
 * A preload of a script gets the same version, so the browser uses what it preloaded.
 */
export function versionAssets(html, versionOf) {
  return html
    .replace(/href="\/static\/css\/styles\.css(?:\?[^"]*)?"/g, () => `href="/static/css/styles.css?v=${versionOf("css/styles.css")}"`)
    .replace(/(src|href)="\/static\/js\/([^"?]+\.js)(?:\?[^"]*)?"/g, (_, attr, file) => `${attr}="/static/js/${file}?v=${versionOf(`js/${file}`)}"`);
}

/** The page without its preloads of /api/ routes: a preload bypasses fetch(), so the shim cannot answer it. */
export const dropApiPreloads = (html) => html.replace(/[ \t]*<link rel="preload" href="\/api\/[^"]*"[^>]*>\n?/g, "");

/** The demo's extra script of a page: the import card of the Admin page. */
export function addPageScripts(html, file) {
  if (file !== "admin.html") return html;
  return html.replace(/<\/body>/i, '    <script type="module" src="/demo/admin-import.js"></script>\n</body>');
}

/** A tiny page that hands over to kitshn (login, logout) or explains what the demo leaves out (/docs). */
function handoverPage(title, script, text) {
  return `<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>${title}</title>
    <link rel="icon" href="/static/favicon/favicon.ico">
    <link rel="stylesheet" href="/static/css/styles.css" />
    ${script ? `<script type="module">${script}</script>` : ""}
</head>
<body>
    <main style="max-width: 36rem; margin: 4rem auto; padding: 0 1.5rem; text-align: center;">
        <h1>${title}</h1>
        <p>${text}</p>
        <p><a href="/">Back to the crew</a></p>
    </main>
</body>
</html>
`;
}

const AUTH_PAGES = {
  // static/js/auth.js sends `?next=<page>`; kitshn's own sign-in takes the same `next`.
  "auth/login/index.html": handoverPage(
    "Signing in…",
    `import kitshn from "/_kitshn/sdk.js";
const next = new URLSearchParams(location.search).get("next");
kitshn.login(next && next.startsWith("/") && !next.startsWith("//") ? next : "/");`,
    "The demo signs you in with kitshn.",
  ),
  "auth/logout/index.html": handoverPage(
    "Signing out…",
    `import kitshn from "/_kitshn/sdk.js";
localStorage.removeItem("auth_user_cache_v1");
kitshn.logout();`,
    "The demo signs you out of kitshn.",
  ),
  "docs/index.html": handoverPage(
    "API documentation",
    "",
    "The demo has no FastAPI server, so it has no /docs. Its pages read and write through the Active Site routes of kitshn under <code>/_kitshn/</code>.",
  ),
};

/** Writes the site into `out` (demo/dist by default); returns the routes of main.py. */
export async function build(out = DIST) {
  const write = async (file, content) => {
    await mkdir(dirname(join(out, file)), { recursive: true });
    await writeFile(join(out, file), content);
  };
  const staticDir = join(ROOT, "static");
  await rm(out, { recursive: true, force: true });
  await cp(staticDir, join(out, "static"), { recursive: true });

  const versions = new Map();
  const versionOf = (file) => versions.get(file) ?? "0";
  for (const file of ["css/styles.css", ...(await readdir(join(staticDir, "js"), { recursive: true })).filter((f) => f.endsWith(".js")).map((f) => `js/${f}`)]) {
    versions.set(file, createHash("sha256").update(await readFile(join(staticDir, file))).digest("hex").slice(0, 10));
  }
  const page = async (file) => addPageScripts(injectShim(dropApiPreloads(versionAssets(await readFile(join(staticDir, file), "utf8"), versionOf))), file);

  const routes = pageRoutes(await readFile(join(ROOT, "main.py"), "utf8"));
  if (!routes.some(([path]) => path === "/")) throw new Error("main.py serves no page at /: pageRoutes no longer reads it.");
  // admin-notifications.html has no route in main.py; the club app serves it only from /static/.
  for (const [path, file] of [...routes, ["/admin-notifications", "admin-notifications.html"]]) await write(routeFile(path), await page(file));
  for (const file of (await readdir(staticDir)).filter((f) => f.endsWith(".html"))) await write(`static/${file}`, await page(file));

  for (const [file, content] of Object.entries(AUTH_PAGES)) await write(file, content);
  await cp(join(ROOT, "demo", "sw.js"), join(out, "sw.js"));
  await cp(join(staticDir, "favicon", "favicon.ico"), join(out, "favicon.ico"));
  await cp(join(ROOT, "demo", "shim.js"), join(out, "demo", "shim.js"));
  await cp(join(ROOT, "demo", "admin-import.js"), join(out, "demo", "admin-import.js"));
  await cp(join(ROOT, "demo", "shim"), join(out, "demo", "shim"), { recursive: true });
  return routes;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const routes = await build();
  console.log(`demo/dist: ${routes.length + 1} pages from static/ (${routes.map(([path]) => path).join(" ")} /admin-notifications)`);
}
