/**
 * The service worker: starts the app without a connection, keeps the pictures that somebody looked at, and shows
 * notifications. It never stores an answer of `/_kitshn/`, except pictures: the app keeps its own copy of the rows.
 *
 * It lives at the address of the old app's worker, so a phone with the old app gets it on the next visit. It then drops
 * the old caches and loads the open windows again, which brings up the new app without a new installation.
 */
import { CACHES, PICTURES_CACHE, SHELL_CACHE } from "../src/caches";
import { openNotification, receive } from "./push";

declare const self: ServiceWorkerGlobalScope;
/** Filled in by vite.config.ts. The release makes this file differ for every version of the app. */
declare const __SHELL__: string[];
declare const __RELEASE__: string;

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
  if (request.mode === "navigate") event.respondWith(navigation(request));
  else if (url.origin === location.origin && url.pathname.startsWith("/assets/")) event.respondWith(asset(request));
  else if (isPicture(url)) event.respondWith(picture(request, event));
});

async function install() {
  const cache = await caches.open(SHELL_CACHE);
  const page = await fetch(SHELL_KEY, { cache: "reload" });
  // A private site answers a signed-out browser with a redirect to its sign-in page. That page is not the app.
  if (!page.ok || page.redirected) throw new Error(`The app did not load (${page.status}), release ${__RELEASE__}.`);
  await cache.addAll(__SHELL__);
  await cache.put(SHELL_KEY, page);
  await self.skipWaiting();
}

async function activate() {
  const old = (await caches.keys()).filter((name) => !CACHES.includes(name));
  await Promise.all(old.map((name) => caches.delete(name)));
  await dropOldAssets();
  await self.clients.claim();
  // Only the old app left other caches. Its windows show its pages until they load again.
  if (old.length === 0) return;
  // Nothing waits for them here: they load through this worker, which answers only after it is active.
  for (const window of await self.clients.matchAll({ type: "window" })) void window.navigate(window.url).catch(() => null);
}

async function dropOldAssets() {
  const cache = await caches.open(SHELL_CACHE);
  const current = new Set([SHELL_KEY, ...__SHELL__]);
  for (const request of await cache.keys())
    if (!current.has(new URL(request.url).pathname)) await cache.delete(request);
}

async function navigation(request: Request): Promise<Response> {
  const network = fetch(request);
  const stored = async () => (await (await caches.open(SHELL_CACHE)).match(SHELL_KEY, BY_ADDRESS)) ?? network;
  const late = new Promise<Response>((resolve) => setTimeout(() => resolve(stored()), NAVIGATION_MS));
  return Promise.race([network, late]).catch(stored);
}

/** The name of an asset holds the hash of its content, so a stored one is always right. */
async function asset(request: Request): Promise<Response> {
  const cache = await caches.open(SHELL_CACHE);
  const stored = await cache.match(request, BY_ADDRESS);
  if (stored) return stored;
  const response = await fetch(request);
  if (response.ok) await cache.put(request, response.clone());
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
