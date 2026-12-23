/** What only an administrator does, in the real app with the real rules behind it. */
import type { Browser } from "playwright";
import { afterAll, beforeAll, beforeEach, expect, it } from "vitest";
import { confirm, launch, visit } from "../support/browser";
import { MEMBER, sampleClub } from "../support/sample";
import { serveApp, startSite, type LocalSite } from "../support/site";

let app: Awaited<ReturnType<typeof serveApp>>, browser: Browser, site: LocalSite;
beforeAll(async () => {
  [app, browser] = await Promise.all([serveApp(), launch()]);
  site = await startSite("owner", app);
});
afterAll(async () => {
  await browser?.close();
  await site?.stop();
  await app?.stop();
});
beforeEach(() => site.load(sampleClub()));
const byId = (collection: string, id: string) => site.rows(collection).find((row) => row.id === id);

it("changes the things of members, who stay their owners", async () => {
  const { page, close } = await visit(browser, `${site.url}/crew?highlight=Leo%20Brook`);
  await page.getByRole("button", { name: "Edit Leo Brook" }).click();
  await page.getByLabel("City").fill("Eilat");
  await page.getByRole("button", { name: "Update Crew Member" }).click();
  await page.getByText("Leo Brook updated").waitFor();
  expect(byId("crew", "leo")).toMatchObject({ createdBy: MEMBER, data: { homes: ["Eilat"] } });
  await close();
});

it("reads every album at Google Photos again, and keeps the date and the crew", async () => {
  const meta = ({ url }: Record<string, unknown>) =>
    url === "https://photos.app.goo.gl/MadeUpCove"
      ? { ok: false, error: "Google Photos has no such album." }
      : { ok: true, meta: { title: "Golden evening", description: "", imageUrl: "https://lh3.googleusercontent.com/fresh", date: "Sep 1", dateIso: null } };
  const before = byId("albums", "ridge")!.data;
  const { page, close } = await visit(browser, `${site.url}/admin`, { hooks: { meta } });
  await page.getByRole("button", { name: "Refresh album covers" }).click();
  await page.getByText("2 of 2 albums read, 1 changed. Google Photos did not show: Sea breeze").waitFor();
  expect(byId("albums", "ridge")!.data).toEqual({ ...before, title: "Golden evening", cover: "https://lh3.googleusercontent.com/fresh" });
  expect(byId("albums", "cove")!.version).toBe(1);
  await close();
});

it("keeps the title and the cover of an album when Google Photos answers with a page without it", async () => {
  const meta = () => ({ ok: true, meta: { title: "Google Photos", description: "No description available.", imageUrl: "", date: "", dateIso: null } });
  const { page, close } = await visit(browser, `${site.url}/admin`, { hooks: { meta } });
  await page.getByRole("button", { name: "Refresh album covers" }).click();
  await page.getByText("2 of 2 albums read, 0 changed. Google Photos did not show: ").waitFor();
  expect(site.rows("albums").map(({ version }) => version)).toEqual([1, 1]);
  await close();
});

it("goes on with the covers while somebody looks at another page, and starts no second run", async () => {
  const meta = () => ({ ok: true, meta: { title: "Golden hour", description: "", imageUrl: "https://lh3.googleusercontent.com/fresh", date: "", dateIso: null } });
  const { page, calls, close } = await visit(browser, `${site.url}/admin`, { hooks: { meta } });
  await page.getByRole("button", { name: "Refresh album covers" }).click();
  await page.getByRole("link", { name: "Crew", exact: true }).click();
  await page.getByText("Mina Vale").waitFor();
  await page.goBack();
  await page.getByRole("heading", { name: "Refresh albums" }).waitFor();
  expect(await page.getByRole("button", { name: "Stop" }).count()).toBe(1);
  await page.getByText("2 of 2 albums read, 2 changed").waitFor();
  await page.getByRole("button", { name: "Refresh album covers" }).waitFor();
  expect(calls.length).toBe(2);
  await close();
});

it("sends an announcement after a question", async () => {
  const { page, calls, close } = await visit(browser, `${site.url}/admin`);
  await page.getByRole("tab", { name: "Notifications" }).click();
  await page.getByLabel("Title").fill("Meeting");
  await page.getByLabel("Message").fill("Tonight at seven");
  await page.getByRole("button", { name: "Send" }).click();
  expect(calls).toEqual([]);
  await confirm(page);
  await page.getByText("The announcement is on its way").waitFor();
  expect(calls).toEqual([{ hook: "broadcast", payload: { title: "Meeting", body: "Tonight at seven" } }]);
  await close();
});

it("manages the names of skills, and takes a deleted one from everybody", async () => {
  const { page, close } = await visit(browser, `${site.url}/admin`);
  await page.getByRole("tab", { name: "Skills & Attributes" }).click();
  await page.getByLabel("New name in Skills").fill("Anchors");
  await page.keyboard.press("Enter");
  await page.getByRole("button", { name: "Delete Anchors" }).waitFor();
  await page.getByRole("button", { name: "Delete Belay", exact: true }).click();
  await page.getByText("It also disappears from Leo Brook, Mina Vale.").waitFor();
  await confirm(page);
  await page.getByText("Belay deleted").waitFor();
  expect(byId("crew", "mina")!.data.skills).toEqual([{ name: "Lead belay" }]);
  expect(site.rows("catalog").map(({ data }) => data.name).sort()).toEqual(["Anchors", "Multi pitch", "Shade"]);
  await close();
});

it("moves the albums of a place that goes away", async () => {
  const { page, close } = await visit(browser, `${site.url}/locations`);
  await page.getByRole("region", { name: "Sunset Ridge" }).getByRole("button", { name: "Delete" }).click();
  await page.getByRole("dialog").getByRole("combobox").selectOption({ label: "Juniper Cove" });
  await confirm(page);
  await expect.poll(() => byId("locations", "ridge")).toBeUndefined();
  expect(byId("albums", "ridge")!.data.location).toBe("cove");
  await close();
});

it("deletes a place on the second try when the first one stopped halfway", async () => {
  const club = sampleClub();
  for (const row of club.rows) if (row.collection === "albums") row.data = { ...row.data, location: "ridge" };
  site.load(club);
  const { page, close } = await visit(browser, `${site.url}/locations`);
  let changes = 0;
  await page.route(/_kitshn\/data\/albums\//, (route) => (++changes === 2 ? route.abort() : route.continue()));
  await page.getByRole("region", { name: "Sunset Ridge" }).getByRole("button", { name: "Delete" }).click();
  await page.getByRole("dialog").getByRole("combobox").selectOption({ label: "Juniper Cove" });
  await confirm(page);
  await page.getByText("The club did not answer").waitFor();
  expect(site.rows("albums").map(({ data }) => data.location).sort()).toEqual(["cove", "ridge"]);
  await confirm(page);
  await page.getByText("Sunset Ridge deleted").waitFor();
  expect(site.rows("albums").map(({ data }) => data.location)).toEqual(["cove", "cove"]);
  await close();
});

it("reads who wants to join", async () => {
  const club = sampleClub();
  club.rows.push({ collection: "requests", id: "r1", data: { email: "new@example.com" }, version: 1, createdBy: null, createdAt: Date.now(), updatedAt: Date.now() });
  site.load(club);
  const { page, close } = await visit(browser, `${site.url}/admin`);
  await page.getByRole("tab", { name: "Join Requests" }).click();
  await page.getByText("new@example.com").waitFor();
  await page.getByRole("button", { name: "Remove" }).click();
  await page.getByText("Nobody is waiting.").waitFor();
  await close();
});
