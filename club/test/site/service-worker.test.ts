/** What a browser keeps: the app that was there before, the app without a connection, and nothing after a sign-out. */
import { readFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { chromium, type Browser, type BrowserContext, type Page } from "playwright";
import { afterAll, beforeAll, beforeEach, expect, it } from "vitest";
import { sampleClub } from "../support/sample";
import { serveApp, startSite, type LocalSite } from "../support/site";

/** The worker that phones have from the old server. When the server leaves the repository, this file moves next to the test. */
const OLD_WORKER = readFileSync(new URL("../../../sw.js", import.meta.url));
const OLD_PAGE = `<!doctype html><title>Old app</title><h1>Old app</h1>
<script>navigator.serviceWorker.register("/sw.js"); localStorage.auth_user_cache_v1 = "{}"; localStorage.keep = "1";</script>`;

let app: Awaited<ReturnType<typeof serveApp>>, site: LocalSite, browser: Browser, server: Server, address: string;
/**
 * One address, first with the old app behind it and then with the new one. `release` counts the versions after that: each
 * has other code and keeps the pictures. `isPrivate` is the site for somebody whose access ended.
 */
let serves: "old" | "new" | "nothing";
let release = 0;
let isPrivate = false;
/** How the files of this release are called, in an answer of the server and in a request to it. */
function released(text: string): string {
  if (release === 0) return text;
  const [, built] = /release (\w{12})\./.exec(text) ?? [];
  const named = text.replace(/\/assets\/([\w-]+\.(?:js|css|woff2))/g, `/assets/v${release}-$1`);
  return built ? named.replaceAll(built, `v${release}`) : named;
}
const SIGN_IN_MS = 5000;
beforeAll(async () => {
  [app, browser] = await Promise.all([serveApp(), chromium.launch()]);
  site = await startSite("anonymous", app);
  site.load(sampleClub());
  server = createServer(async (request, response) => {
    if (serves === "nothing") return void request.socket.destroy();
    if (serves === "old") {
      const script = request.url === "/sw.js";
      const found = script || !request.url!.includes(".");
      return void response.writeHead(found ? 200 : 404, { "content-type": script ? "text/javascript" : "text/html" }).end(script ? OLD_WORKER : OLD_PAGE);
    }
    if (/^\/(_kitshn\/log(in|out)|cdn-cgi\/)/.test(request.url!)) {
      await new Promise((resolve) => setTimeout(resolve, SIGN_IN_MS));
      return void response.writeHead(200, { "content-type": "text/html" }).end("<h1>Your email, please</h1>");
    }
    if (isPrivate && request.url!.startsWith("/_kitshn/"))
      return void response.writeHead(401, { "content-type": "application/json" }).end('{"error":{"code":"sign-in","message":"Sign in."}}');
    // kitshn gives the page of an app only to a request for a document. A browser does not mark the request of a worker so.
    const isPage = request.url !== "/" && !/^\/_kitshn\/|\./.test(request.url!);
    if (isPage && request.headers["sec-fetch-dest"] !== "document")
      return void response.writeHead(404, { "content-type": "text/plain", "cache-control": "no-store" }).end("Not found.");
    const code = /^\/assets\/(v\d+-)?.*\.(js|css|woff2)$/.exec(request.url!);
    if (code && (code[1] ?? "") !== (release ? `v${release}-` : "")) return void response.writeHead(404).end();
    const answer = await fetch(site.url + request.url!.replace(/^\/assets\/v\d+-/, "/assets/"), { redirect: "manual" });
    const headers = Object.fromEntries([...answer.headers].filter(([name]) => !/^(content-(encoding|length)|transfer-encoding|connection)$/.test(name)));
    const body = Buffer.from(await answer.arrayBuffer());
    const names = request.url === "/" || request.url === "/sw.js";
    response.writeHead(answer.status, headers).end(names ? released(body.toString()) : body);
  }).listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  address = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(async () => {
  await browser?.close();
  server?.closeAllConnections();
  server?.close();
  await site?.stop();
  await app?.stop();
});

let context: BrowserContext, page: Page;
beforeEach(async () => {
  [release, isPrivate] = [0, false];
  context = await browser.newContext();
  page = await context.newPage();
  page.setDefaultTimeout(8000);
  return () => context.close();
});
const workerIsReady = () => page.evaluate(async () => {
  await navigator.serviceWorker.ready;
  while (!navigator.serviceWorker.controller) await new Promise((resolve) => setTimeout(resolve, 20));
});
const cacheNames = () => page.evaluate(() => caches.keys());
/** Publishes another version, and waits until its service worker is in charge of the open tab. */
async function publish() {
  release++;
  await page.evaluate(async () => (await navigator.serviceWorker.ready).update());
  // The worker of the release before is active until the new one has all of its files.
  const inCharge = () => page.evaluate(async () => {
    const { installing, waiting, active } = await navigator.serviceWorker.ready;
    return !installing && !waiting && active?.state === "activated";
  });
  await expect.poll(inCharge).toBe(true);
  expect(await cacheNames()).toContain(`club-shell-v${release}`);
}
const rowsAreKept = () => page.evaluate(async () => Boolean(await caches.match("/club.json")));

it("brings the new app to a browser that has the old one, on one visit and without a tap", async () => {
  serves = "old";
  await page.goto(`${address}/crew`);
  await workerIsReady();
  await page.reload();
  expect(await cacheNames()).toEqual(["climbing-app-cache-v3"]);

  serves = "new";
  await page.goto(`${address}/crew`);
  await page.getByText("Mina Vale").waitFor();
  await expect.poll(cacheNames).not.toContain("climbing-app-cache-v3");
  // The old app and its login are gone, and what other code keeps here stays.
  expect(await page.evaluate(() => ({ ...localStorage }))).toEqual({ keep: "1" });
  await page.reload();
  await page.getByText("Mina Vale").waitFor();
});

it("shows every page that somebody opens or loads again, although the site does not find it for the worker", async () => {
  serves = "new";
  await page.goto(`${address}/crew`);
  await workerIsReady();
  for (const path of ["/albums", "/crew"]) {
    await page.goto(address + path);
    await page.locator("#app > *").first().waitFor();
    await page.reload();
    await page.locator("#app > *").first().waitFor();
  }
});

it("starts without a connection, on every page, with the club of the last visit", async () => {
  serves = "new";
  await page.goto(`${address}/crew`);
  await page.getByText("Mina Vale").waitFor();
  await workerIsReady();
  await expect.poll(rowsAreKept).toBe(true);

  serves = "nothing";
  await context.setOffline(true);
  await page.goto(`${address}/albums?people=Leo%20Brook`);
  await page.getByText("Golden hour").waitFor();
  expect(await page.getByText("Sea breeze").count()).toBe(0);
  await page.getByText("🔴 Offline mode").waitFor();
  // The map comes in its own file, which nobody opened before.
  await page.getByRole("link", { name: "Locations", exact: true }).click();
  await page.getByRole("heading", { name: "Sunset Ridge" }).waitFor();
});

it("keeps no row and no answer about the visitor in the caches of the service worker", async () => {
  serves = "new";
  await page.goto(`${address}/crew`);
  await page.getByText("Mina Vale").waitFor();
  await workerIsReady();
  await page.reload();
  await page.getByText("Mina Vale").waitFor();
  const kept = await page.evaluate(async () => {
    const names = (await caches.keys()).filter((name) => name !== "club-data");
    const requests = await Promise.all(names.map(async (name) => (await caches.open(name)).keys()));
    return requests.flat().map((request) => new URL(request.url).pathname);
  });
  expect(kept).toContain("/");
  expect(kept.filter((path) => path.startsWith("/_kitshn/"))).toEqual([]);
});

it("opens a page that nobody opened yet in a tab from before a release", async () => {
  serves = "new";
  await page.goto(`${address}/crew`);
  await page.getByText("Mina Vale").waitFor();
  await workerIsReady();
  await publish();
  await page.getByRole("link", { name: "Locations", exact: true }).click();
  await page.getByRole("heading", { name: "Sunset Ridge" }).waitFor();
});

it("keeps two releases, and a picture that stays the same through all of them", async () => {
  serves = "new";
  await page.goto(`${address}/crew`);
  await workerIsReady();
  await page.getByRole("link", { name: "Knowledge" }).click();
  await page.locator("img[src*='knowledge-full']").waitFor();
  await publish();
  await publish();
  await expect.poll(async () => (await cacheNames()).filter((name) => name.startsWith("club-shell-"))).toEqual(["club-shell-v1", "club-shell-v2"]);
  serves = "nothing";
  await page.goto(`${address}/knowledge`);
  await page.locator("img[src*='knowledge-full']").waitFor();
});

it("leaves the pages of the sign-in to the server, however long they take", async () => {
  serves = "new";
  await page.goto(`${address}/crew`);
  await workerIsReady();
  await Promise.all(
    ["/_kitshn/login?next=%2Fcrew", "/_kitshn/logout", "/cdn-cgi/access/login"].map(async (path) => {
      const tab = await context.newPage();
      await tab.goto(address + path);
      expect(await tab.locator("h1").textContent(), path).toBe("Your email, please");
      await tab.close();
    }),
  );
});

it("shows and keeps nothing of the club when the site refuses a visitor", async () => {
  serves = "new";
  await page.goto(`${address}/crew`);
  await page.getByText("Mina Vale").waitFor();
  await workerIsReady();
  await expect.poll(rowsAreKept).toBe(true);
  await page.evaluate(async () => (await caches.open("club-pictures")).put("/_kitshn/uploads/made-up", new Response("x")));
  const copy = await page.evaluate(async () => (await caches.match("/club.json"))!.text());
  isPrivate = true;
  // The copy and the refusal race, so once is not enough.
  for (let visit = 0; visit < 5; visit++) {
    await page.evaluate(async (rows) => (await caches.open("club-data")).put("/club.json", new Response(rows)), copy);
    await page.reload();
    await page.getByRole("heading", { name: "The club is for its members" }).waitFor();
    await page.waitForTimeout(200);
    expect(await page.getByText("Mina Vale").count()).toBe(0);
    await expect.poll(cacheNames).toEqual([expect.stringMatching(/^club-shell-/)]);
  }
});
