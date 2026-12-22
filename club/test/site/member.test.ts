/** What a guest and a member do on the pages: the real app in a browser, with the real rules behind it. */
import type { Browser } from "playwright";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { confirm, launch, PNG, slowDown, visit, type Visit } from "../support/browser";
import { MEMBER, sampleClub } from "../support/sample";
import { serveApp, startSite, type LocalSite } from "../support/site";

const PICTURE = { name: "picture.png", mimeType: "image/png", buffer: PNG };
let app: Awaited<ReturnType<typeof serveApp>>, browser: Browser, guestSite: LocalSite, site: LocalSite;
beforeAll(async () => {
  [app, browser] = await Promise.all([serveApp(), launch()]);
  [guestSite, site] = await Promise.all([startSite("anonymous", app), startSite("use", app)]);
});
afterAll(async () => {
  await browser?.close();
  await Promise.all([guestSite?.stop(), site?.stop()]);
  await app?.stop();
});
beforeEach(() => {
  guestSite.load(sampleClub());
  site.load(sampleClub());
});
const row = (collection: string, name: string) => site.rows(collection).find(({ data }) => data.name === name || data.title === name);

describe("a guest", () => {
  it("reads every page and finds no button that changes something of others", async () => {
    const { page, close } = await visit(browser, `${guestSite.url}/`);
    await page.getByText("Mina Vale").waitFor();
    for (const [link, text] of [["Albums", "Golden hour"], ["Locations", "A west-facing wall."], ["Memes", "No memes yet"]] as const) {
      await page.getByRole("link", { name: link, exact: true }).click();
      await page.getByText(text).waitFor();
      expect(await page.getByRole("button", { name: /^(Edit|Delete)$/ }).count()).toBe(0);
    }
    await page.getByRole("link", { name: "Knowledge" }).click();
    await page.locator("img[src*='knowledge']").first().waitFor();
    await close();
  });

  it("gets the sign-in for a change, and can ask to join there", async () => {
    const { page, close } = await visit(browser, `${guestSite.url}/albums`);
    await page.getByRole("button", { name: "Add an album" }).click();
    const dialog = page.getByRole("dialog", { name: "Sign in to do that" });
    await dialog.getByLabel("Your email").fill("new@example.com");
    await dialog.getByRole("button", { name: "Ask to join" }).click();
    await dialog.getByText("Your request is on its way").waitFor();
    expect(guestSite.rows("requests").map(({ data }) => data)).toEqual([{ email: "new@example.com" }]);
    // The sign-in of kitshn brings the visitor back to what they wanted to do.
    const signIn = page.waitForRequest((request) => new URL(request.url()).pathname === "/_kitshn/login");
    await dialog.getByRole("button", { name: "Sign in" }).click();
    expect(decodeURIComponent((await signIn).url())).toContain("/albums?action=add");
    await close();
  });

  it("opens the shared links of the old app", async () => {
    const { page, close } = await visit(browser, `${guestSite.url}/albums?people=Mina%20Vale,Leo%20Brook`);
    await page.getByText("Golden hour").waitFor();
    expect(await page.locator(".album-card").count()).toBe(1);
    await page.goto(`${guestSite.url}/albums?album=${encodeURIComponent("https://photos.app.goo.gl/MadeUpCove")}`);
    await page.locator(".album-card.spotlight", { hasText: "Sea breeze" }).waitFor();
    await page.goto(`${guestSite.url}/crew?highlight=leo%20brook`);
    await page.locator("tr[aria-selected=true]", { hasText: "Leo Brook" }).waitFor();
    await page.goto(`${guestSite.url}/locations?highlight=Sunset%20Ridge&selected_map_icon=Wall`);
    const maps = page.getByRole("region", { name: "Sunset Ridge" }).getByRole("link", { name: "Google Maps" });
    await expect.poll(() => maps.getAttribute("href")).toContain("32.742,35.073");
    await close();
  });

  it("filters the albums, and shares the filter with the address", async () => {
    const { page, close } = await visit(browser, `${guestSite.url}/albums`);
    await page.getByRole("button", { name: "Filter albums" }).click();
    await page.getByRole("checkbox", { name: "Ari Fern" }).check();
    await page.getByText("Showing 1 of 2 albums").waitFor();
    expect(new URL(page.url()).searchParams.get("people")).toBe("Ari Fern");
    await page.getByRole("button", { name: "Clear All" }).click();
    await expect.poll(() => page.locator(".album-card").count()).toBe(2);
    await close();
  });

  it("sees the markers of every place on the map, and the places inside of a chosen area", async () => {
    const { page, close } = await visit(browser, `${guestSite.url}/locations`);
    await expect.poll(() => page.locator(".overview .overview-pin").count()).toBe(2);
    await page.getByRole("button", { name: /Select area/ }).click();
    const pin = (await page.locator(".overview .overview-pin").first().boundingBox())!;
    const [x, y] = [pin.x + pin.width / 2, pin.y + pin.height / 2];
    await page.mouse.move(x - 40, y - 40);
    await page.mouse.down();
    await page.mouse.move(x + 40, y + 40, { steps: 4 });
    await page.mouse.up();
    await expect.poll(() => page.locator("section.location").count()).toBe(1);
    await close();
  });

  it("finds no administration", async () => {
    const { page, close } = await visit(browser, `${guestSite.url}/admin`);
    await page.getByRole("heading", { name: "For administrators" }).waitFor();
    await close();
  });
});

describe("a member", () => {
  const visitClub = (path: string, options?: Parameters<typeof visit>[2]) => visit(browser, site.url + path, options);
  /** The app sends these after the change is saved and does not wait for them. */
  const news = (calls: Visit["calls"]) => calls.filter(({ hook }) => hook === "notify").map(({ payload }) => payload);

  it("adds, changes and deletes a climber with a face", async () => {
    const { page, calls, close } = await visitClub("/crew");
    await page.getByRole("button", { name: "Add a climber" }).click();
    const form = page.getByRole("dialog");
    await form.getByLabel("Full Name").fill("Rae Park");
    await form.getByLabel("City").fill("Jerusalem");
    await form.getByRole("button", { name: "Belay", exact: true }).click();
    await form.getByLabel("Profile Image").setInputFiles(PICTURE);
    await page.getByRole("dialog", { name: "Crop Profile Image" }).locator("button.primary").click();
    await form.getByRole("button", { name: "Add Crew Member" }).click();
    await page.getByRole("img", { name: "Rae Park" }).waitFor();
    const stored = row("crew", "Rae Park")!;
    expect(stored).toMatchObject({ createdBy: MEMBER, data: { homes: ["Jerusalem"], skills: [{ name: "Belay" }], face: { width: 400, height: 400 } } });
    await expect.poll(() => news(calls)).toEqual([{ type: "crew_member_added", name: "Rae Park" }]);

    await page.getByRole("button", { name: "Edit Rae Park" }).click();
    await form.getByLabel("Full Name").fill("Rae Parker");
    await form.getByRole("button", { name: "Update Crew Member" }).click();
    await page.getByText("Rae Parker updated").waitFor();
    expect(row("crew", "Rae Parker")!.data.face).toEqual(stored.data.face);

    await page.getByRole("button", { name: "Edit Rae Parker" }).click();
    await form.getByRole("button", { name: "Delete" }).click();
    await confirm(page);
    await page.getByText("Rae Parker deleted").waitFor();
    expect([row("crew", "Rae Parker"), site.uploads()]).toEqual([undefined, 0]);
    await close();
  });

  it("adds, changes and deletes an album, and notes what somebody learned there", async () => {
    const url = "https://photos.app.goo.gl/MadeUpNew";
    const meta = () => ({
      ok: true,
      meta: { title: "Morning light", description: "Slabs", imageUrl: "https://lh3.googleusercontent.com/new", date: "Jun 6, 2026", dateIso: "2026-06-06" },
    });
    const { page, calls, close } = await visitClub("/albums", { hooks: { meta } });
    await page.getByRole("button", { name: "Add an album" }).click();
    const form = page.getByRole("dialog", { name: "Add New Album" });
    await form.getByLabel("Google Photos Album URL").fill(url);
    await form.getByText("Album found").waitFor();
    await form.getByRole("checkbox", { name: "Juniper Cove" }).check();
    await form.getByRole("checkbox", { name: "Leo Brook" }).check();
    await form.getByRole("checkbox", { name: "Mina Vale" }).check();
    // Mina belongs to an administrator, so only Leo offers it.
    expect(await form.getByTitle(/learn something new/).count()).toBe(1);
    await form.getByTitle("Did Leo Brook learn something new?").click();
    const learned = page.getByRole("dialog").last();
    await learned.getByRole("button", { name: "Multi pitch" }).click();
    await learned.locator(".actions button").last().click();
    await form.getByRole("button", { name: "Add Album" }).click();
    await page.getByText("⚡ Learned: Leo Brook: Multi pitch").waitFor();
    const album = row("albums", "Morning light")!;
    expect(album).toMatchObject({ createdBy: MEMBER, data: { url, day: "2026-06-06", location: "cove", crew: ["leo", "mina"] } });
    expect(row("crew", "Leo Brook")!.data.achievements).toEqual([{ name: "Multi pitch", album: album.id }]);
    await expect.poll(() => news(calls)).toMatchObject([{ type: "album_created", title: "Morning light", crew: ["Leo Brook", "Mina Vale"] }]);

    await page.getByRole("button", { name: "Edit albums" }).click();
    expect(await page.getByRole("button", { name: "Golden hour" }).isDisabled()).toBe(true);
    await page.getByRole("button", { name: "Morning light" }).click();
    const edit = page.getByRole("dialog", { name: "Edit Album" });
    await edit.getByRole("checkbox", { name: "Mina Vale" }).uncheck();
    await edit.getByRole("button", { name: "Update Album" }).click();
    await page.getByText("Morning light updated").waitFor();
    expect(row("albums", "Morning light")!.data.crew).toEqual(["leo"]);

    await page.getByRole("button", { name: "Morning light" }).click();
    await edit.getByRole("button", { name: "Delete" }).click();
    await confirm(page);
    await page.getByText("Morning light deleted").waitFor();
    expect(row("albums", "Morning light")).toBeUndefined();
    await close();
  });

  it("does not add the same album twice, or a link that is no album", async () => {
    const { page, close } = await visitClub("/albums?action=add");
    const link = page.getByLabel("Google Photos Album URL");
    await link.fill("https://photos.app.goo.gl/MadeUpCove");
    await page.getByText("This album already exists.").waitFor();
    await link.fill("https://example.org/album");
    await page.getByText("Use the share link of an album").waitFor();
    await close();
  });

  it("changes the own place with its map, and not the place of somebody else", async () => {
    const { page, close } = await visitClub("/locations");
    await page.getByRole("region", { name: "Sunset Ridge" }).waitFor();
    expect(await page.getByRole("region", { name: "Sunset Ridge" }).getByRole("button", { name: /^(Edit|Delete)$/ }).count()).toBe(0);
    await page.getByRole("region", { name: "Juniper Cove" }).getByRole("button", { name: "Edit" }).click();
    const editor = page.getByRole("region", { name: "Edit Juniper Cove" });
    await editor.getByLabel("Description").fill("Short routes.");
    await editor.getByRole("button", { name: "Shade" }).click();
    await editor.getByLabel("Text of the icon").fill("Wall");
    await editor.getByRole("button", { name: "Place", exact: true }).click();
    await editor.locator(".map").click({ position: { x: 60, y: 60 } });
    await editor.getByRole("button", { name: "📍 Wall" }).waitFor(); // The map shows the text as well, under the mouse.
    await editor.getByRole("button", { name: "Save" }).click();
    await page.getByText("Juniper Cove updated").waitFor();
    const { data } = row("locations", "Juniper Cove")!;
    expect(data).toMatchObject({ description: "Short routes.", attributes: [{ key: "Shade", value: "" }] });
    expect(data.markers).toMatchObject([{ label: "Parking", lat: 32.602 }, { label: "Wall", emoji: "📍" }]);

    const card = page.getByRole("region", { name: "Juniper Cove", exact: true });
    await card.getByText("Short routes.").waitFor();
    await card.getByRole("button", { name: "Edit" }).click();
    await editor.getByRole("button", { name: "Cancel" }).click();
    await card.getByText("Short routes.").waitFor();
    await close();
  });

  it("adds a place in the form of an album, and deletes it, also while the site is slow", async () => {
    const { page, close } = await visitClub("/albums?action=add");
    await slowDown(page, 1300);
    await page.getByRole("button", { name: "Add new location…" }).click();
    await page.getByLabel("Name of the new location").fill("Moonstone");
    await page.getByRole("button", { name: "Add", exact: true }).click();
    await page.getByRole("checkbox", { name: "Moonstone", checked: true }).waitFor();
    expect(row("locations", "Moonstone")?.createdBy).toBe(MEMBER);
    await page.goto(`${site.url}/locations`);
    await page.getByRole("region", { name: "Moonstone" }).getByRole("button", { name: "Delete" }).click();
    await confirm(page);
    await page.getByText("Moonstone deleted").waitFor();
    expect(row("locations", "Moonstone")).toBeUndefined();
    await close();
  });

  it("adds two memes at once, and deletes one with its picture", async () => {
    const { page, calls, close } = await visitClub("/memes");
    await page.getByRole("button", { name: "Add memes" }).click();
    await page.getByLabel("Meme Images").setInputFiles([PICTURE, { ...PICTURE, name: "second.png" }]);
    await page.getByRole("button", { name: "Add 2 Memes" }).click();
    await expect.poll(() => page.getByRole("img", { name: "Meme", exact: true }).count()).toBe(2);
    await expect.poll(() => news(calls)).toHaveLength(2);
    await page.getByRole("button", { name: "Meme options" }).first().click();
    await page.getByRole("button", { name: "Delete" }).click();
    await confirm(page);
    await expect.poll(() => [site.rows("memes").length, site.uploads()]).toEqual([1, 1]);
    await close();
  });

  it("finds the order of the crew again", async () => {
    const first = await visitClub("/crew");
    const names = (page: Visit["page"]) => page.locator(".col-name").allTextContents();
    await first.page.getByRole("button", { name: "Name" }).click();
    await expect.poll(() => names(first.page)).toEqual(["Mina Vale", "Leo Brook", "Ari Fern"]);
    await first.page.waitForLoadState("networkidle");
    await first.close();
    const second = await visitClub("/crew");
    await expect.poll(() => names(second.page)).toEqual(["Mina Vale", "Leo Brook", "Ari Fern"]);
    await second.close();
  });

  it("learns that somebody else was faster, and loses nothing", async () => {
    const { page, close } = await visitClub("/crew?highlight=Leo%20Brook");
    await page.getByRole("button", { name: "Edit Leo Brook" }).click();
    const changed = sampleClub();
    const leo = changed.rows.find(({ id, collection }) => id === "leo" && collection === "crew")!;
    leo.data = { ...leo.data, homes: ["Haifa"] };
    site.load(changed);
    await page.getByLabel("City").fill("Eilat");
    await page.getByRole("button", { name: "Update Crew Member" }).click();
    await page.getByText("Somebody changed this in the meantime").waitFor();
    expect(row("crew", "Leo Brook")!.data.homes).toEqual(["Haifa"]);
    await close();
  });
});
