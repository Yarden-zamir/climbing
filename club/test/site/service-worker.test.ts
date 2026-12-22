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
/** One address, first with the old app behind it and then with the new one. */
let serves: "old" | "new" | "nothing";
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
    const answer = await fetch(site.url + request.url, { redirect: "manual" });
    const headers = Object.fromEntries([...answer.headers].filter(([name]) => !/^(content-(encoding|length)|transfer-encoding|connection)$/.test(name)));
    response.writeHead(answer.status, headers).end(Buffer.from(await answer.arrayBuffer()));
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
