// Build the public demo from the club's HTML routes and selected assets. Only the copies in demo/dist change.
import { writeArtwork } from "./art.mjs";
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

export function addPageScripts(html, file) {
  if (file === "admin.html") {
    html = html.replace('<div id="dashboard" class="admin-section active">', `$&
      <section id="requests" hidden><h2>Join requests</h2><p role="status"></p><ul></ul></section>`);
  }
  if (file === "privacy.html") {
    html = html.replace(/<!-- Privacy Link -->[\s\S]*?<\/a>/, "").replace('<script src="/static/js/pages/privacy.js"></script>', "");
    html = html.replace(/<main>[\s\S]*?<\/footer>/, `<main class="demo-access">
        <h1>Demo privacy</h1>
        <p>Visitors see fictional climbers, albums, memes and locations. Do not use the sample map for navigation.</p>
        <p>Only the site owner sees your request email. The owner reviews requests in Kitshn. Cloudflare Access handles sign-in.</p>
        <p>Approved members can see each other’s posts, files and member identifiers. Use test content only. Shared album links can grant access outside the demo.</p>
        <p>Notifications are optional. Sign out to stop them on this device.</p>
        <a href="/">Back to the crew</a>
      </main>`);
  }
  if (file === "crew.html")
    html = html.replace("</nav>", `</nav>
      <aside class="demo-banner"><span>Club demo · Explore a sample crew</span><a href="/join">Join the demo</a></aside>`);
  return html.replace("</head>", '<link rel="stylesheet" href="/demo/access.css"><script type="module" src="/demo/access.js"></script></head>');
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
    <link rel="stylesheet" href="/demo/access.css">
    ${script ? '<script type="module" src="/demo/access.js"></script>' : ""}
</head>
<body>
    <main class="demo-access">
        <h1>${title}</h1>
        ${text}
        <p><a id="back" href="/">Back to the demo</a></p>
    </main>
</body>
</html>
`;
}

const login = handoverPage("Club demo", true, `<p>Approved members can sign in with Cloudflare Access and return to the demo.</p>
    <button id="sign-in">Sign in</button>
    <form>
      <h2>New here?</h2>
      <p>Request access to add your own test content. Only the demo owner can read your request.</p>
      <label>Email for sign-in<input type="email" name="email" autocomplete="email" maxlength="254" required></label>
      <button>Request access</button>
    </form>
    <p role="status"></p>`);
const AUTH_PAGES = {
  "auth/login/index.html": login,
  "join/index.html": login,
  "auth/return/index.html": handoverPage("Welcome back", true, "<p>Checking access…</p>"),
  "auth/logout/index.html": handoverPage("Sign out", true, "<p>Ending this session…</p>"),
  "docs/index.html": handoverPage(
    "API documentation",
    "",
    "<p>The demo uses Kitshn Active Site routes under <code>/_kitshn/</code>. It does not issue API tokens.</p>",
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
  // Only frontend assets. Never copy static/photos, local exports or arbitrary files into a public release.
  const assets = ["css", "js", "icons", "emoji", "favicon", "manifest.json", "knowledge-full.webp", "knowledge-preview.webp"];
  for (const path of assets) await cp(join(staticDir, path), join(out, "static", path), { recursive: true });
  await writeArtwork(write);
  const auth = await readFile(join(staticDir, "js/auth.js"), "utf8");
  const adapter = await readFile(join(ROOT, "demo/auth.js"), "utf8");
  const marker = "// Initialize auth manager as early as possible";
  if (!auth.includes(marker)) throw new Error("Check the demo auth adapter against the new AuthManager.");
  const demoAuth = auth.replace(marker, () => adapter + "\n" + marker)
    .replace("encodeURIComponent(page)", "encodeURIComponent(page + location.hash)");
  await write("static/js/auth.js", demoAuth);
  // The club checks the key before its lazy load. Keep the registration check, then load the key on opt-in.
  const notifications = await readFile(join(staticDir, "js/notifications.js"), "utf8");
  await write("static/js/notifications.js", notifications
    .replace("if (!this.registration || !this.vapidPublicKey)", "if (!this.registration)")
    .replace("console.log('Push subscription created:', this.subscription);", ""));
  for (const file of ["access.css", "access.js"]) await cp(join(ROOT, "demo", file), join(out, "demo", file));

  const versions = new Map();
  const versionOf = (file) => versions.get(file) ?? "0";
  for (const file of ["css/styles.css", ...(await readdir(join(staticDir, "js"), { recursive: true })).filter((f) => f.endsWith(".js")).map((f) => `js/${f}`)]) {
    versions.set(file, createHash("sha256").update(await readFile(join(out, "static", file))).digest("hex").slice(0, 10));
  }
  const page = async (file) => versionAssets(addPageScripts(injectShim(dropApiPreloads(await readFile(join(staticDir, file), "utf8"))), file), versionOf);

  const routes = pageRoutes(await readFile(join(ROOT, "main.py"), "utf8"));
  if (!routes.some(([path]) => path === "/")) throw new Error("main.py serves no page at /: pageRoutes no longer reads it.");
  // admin-notifications.html has no route in main.py; the club app serves it only from /static/.
  for (const [path, file] of [...routes, ["/admin-notifications", "admin-notifications.html"]]) await write(routeFile(path), await page(file));
  for (const file of new Set([...routes.map(([, file]) => file), "admin-notifications.html"])) await write(`static/${file}`, await page(file));

  for (const [file, content] of Object.entries(AUTH_PAGES)) await write(file, content);
  await cp(join(ROOT, "demo", "sw.js"), join(out, "sw.js"));
  await cp(join(staticDir, "favicon", "favicon.ico"), join(out, "favicon.ico"));
  await cp(join(ROOT, "demo", "shim.js"), join(out, "demo", "shim.js"));
  await cp(join(ROOT, "demo", "shim"), join(out, "demo", "shim"), { recursive: true });
  return routes;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const routes = await build();
  console.log(`demo/dist: ${routes.length + 1} pages from static/ (${routes.map(([path]) => path).join(" ")} /admin-notifications)`);
}
