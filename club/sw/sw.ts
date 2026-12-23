/**
 * The service worker: starts the app without a connection, keeps the pictures that somebody looked at, and shows
 * notifications. It never stores an answer of `/_kitshn/`, except pictures: the app keeps its own copy of the rows.
 *
 * It lives at the address of the old app's worker, so a phone with the old app gets it on the next visit. It then drops
 * the old caches and loads the open windows again, which brings up the new app without a new installation.
 */
import { DATA_CACHE, OUR_PREFIX, PICTURES_CACHE, SHELL_PREFIX } from "../src/caches";
import { openNotification, receive } from "./push";

declare const self: ServiceWorkerGlobalScope;
/** Filled in by vite.config.ts: the files of the app, and those that load only when somebody needs them. */
declare const __SHELL__: string[];
declare const __ON_DEMAND__: string[];
/** Makes this file differ for every version of the app. */
declare const __RELEASE__: string;

const SHELL_CACHE = SHELL_PREFIX + __RELEASE__;
const SHELL_KEY = "/";
const PICTURES_KEPT = 400;
/** The address alone says what a stored file is. Without this, a `Vary` header of the server would hide it. */
const BY_ADDRESS = { ignoreVary: true };
/** On a mountain a request can hang for minutes. After this time the stored app starts. */
const NAVIGATION_MS = 4000;

self.addEventListener("install", (event) => event.waitUntil(install()));
self.addEventListener("activate", (event) => event.waitUntil(activate()));
self.addEventListener("push", (event) => event.waitUntil(receive(self, event)));
self.addEventListener("notificationclick", (event) => event.waitUntil(openNotification(self, event)));
self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (request.mode === "navigate") {
    if (!isSignIn(url)) event.respondWith(navigation(request));
  } else if (url.origin === location.origin && url.pathname.startsWith("/assets/")) event.respondWith(asset(request));
  else if (isPicture(url)) event.respondWith(picture(request, event));
});

/** The pages of kitshn and Cloudflare Access for the sign-in. They are not the app, however long they take. */
const isSignIn = ({ pathname }: URL) => pathname.startsWith("/_kitshn/") || pathname.startsWith("/cdn-cgi/");

async function install() {
  try {
    const page = await fetch(SHELL_KEY, { cache: "reload" });
    // A private site answers a signed-out browser with a redirect to its sign-in page. That page is not the app.
    if (!page.ok || page.redirected) throw new Error(`The app did not load (${page.status}), release ${__RELEASE__}.`);
    const cache = await caches.open(SHELL_CACHE);
    // Most files stay the same from one release to the next, and their names say so.
    await Promise.all(__SHELL__.map(async (path) => (await copyKept(cache, path)) || cache.add(path)));
    await Promise.all(__ON_DEMAND__.map((path) => copyKept(cache, path)));
    await cache.put(SHELL_KEY, page);
  } catch (error) {
    await caches.delete(SHELL_CACHE); // Half a release must not count as the one before.
    throw error;
  }
  await self.skipWaiting();
}

/** Takes over a file that this browser has already, and says whether it had it. */
async function copyKept(cache: Cache, path: string): Promise<boolean> {
  const kept = await caches.match(path, BY_ADDRESS);
  if (kept) await cache.put(path, kept);
  return Boolean(kept);
}

async function activate() {
  const names = await caches.keys(); // The oldest first.
  // A tab that is open still runs the release before, and may need a page of it that nobody opened yet.
  const before = names.filter((name) => name.startsWith(SHELL_PREFIX) && name !== SHELL_CACHE).at(-1);
  const kept = [SHELL_CACHE, before, PICTURES_CACHE, DATA_CACHE];
  await Promise.all(names.filter((name) => !kept.includes(name)).map((name) => caches.delete(name)));
  await self.clients.claim();
  // Only the old app left other caches. Its windows show its pages until they load again.
  if (names.every((name) => name.startsWith(OUR_PREFIX))) return;
  // Nothing waits for them here: they load through this worker, which answers only after it is active.
  for (const window of await self.clients.matchAll({ type: "window" })) void window.navigate(window.url).catch(() => null);
}

async function navigation(request: Request): Promise<Response> {
  const network = fetch(request);
  const stored = async () => (await (await caches.open(SHELL_CACHE)).match(SHELL_KEY, BY_ADDRESS)) ?? network;
  // Every page is the app. A browser does not mark the request of a worker as one for a page, so the site can answer 404.
  const page = network.then((answer) => (answer.status === 404 ? stored() : answer));
  const late = new Promise<Response>((resolve) => setTimeout(() => resolve(stored()), NAVIGATION_MS));
  return Promise.race([page, late]).catch(stored);
}

/** The name of an asset holds the hash of its content, so a stored one is always right. */
async function asset(request: Request): Promise<Response> {
  const stored = await caches.match(request, BY_ADDRESS); // Of this release, or of the one before.
  if (stored) return stored;
  const response = await fetch(request);
  // A site can answer with its first page for a file that is gone.
  const isFile = response.ok && !response.headers.get("content-type")?.startsWith("text/html");
  if (isFile) await (await caches.open(SHELL_CACHE)).put(request, response.clone());
  return response;
}

const isPicture = (url: URL) =>
  (url.origin === location.origin && url.pathname.startsWith("/_kitshn/uploads/")) ||
  url.hostname.endsWith(".googleusercontent.com");

/** Neither an upload nor a cover at Google Photos ever changes at its address. */
async function picture(request: Request, event: FetchEvent): Promise<Response> {
  const cache = await caches.open(PICTURES_CACHE);
  const stored = await cache.match(request.url, BY_ADDRESS);
  if (stored) return stored;
  try {
    // With CORS, because the browser hides whether another answer is a picture or an error page.
    const response = await fetch(request.url, { mode: "cors", credentials: "same-origin", referrerPolicy: "no-referrer" });
    if (response.ok && !response.redirected && response.headers.get("content-type")?.startsWith("image/"))
      event.waitUntil(keep(cache, request.url, response.clone()));
    return response;
  } catch {
    return fetch(request);
  }
}

async function keep(cache: Cache, url: string, response: Response) {
  await cache.put(url, response);
  const keys = await cache.keys();
  await Promise.all(keys.slice(0, Math.max(0, keys.length - PICTURES_KEPT)).map((key) => cache.delete(key)));
}
