/** What people run into: an older iPhone, a slow or lost connection, only a keyboard, and two people at once. */
import type { Browser, Page } from "playwright";
import { devices } from "playwright";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { comeBack, launch, PNG, visit, type Visit } from "../support/browser";
import { MEMBER, SAMPLE, sampleClub } from "../support/sample";
import { serveApp, startSite, type LocalSite } from "../support/site";

let app: Awaited<ReturnType<typeof serveApp>>, browser: Browser, site: LocalSite;
beforeAll(async () => {
  [app, browser] = await Promise.all([serveApp(), launch()]);
  site = await startSite("use", app);
});
afterAll(async () => {
  await browser?.close();
  await site?.stop();
  await app?.stop();
});
beforeEach(() => site.load(sampleClub()));

/** Somebody else adds a row. */
function elsewhere(collection: string, data: object) {
  const club = sampleClub();
  const at = Date.now();
  club.rows.push({ collection, id: "elsewhere", data, version: 1, createdBy: null, createdAt: at, updatedAt: at });
  site.load(club);
}
const openClub = (path: string, options?: Parameters<typeof visit>[2]) => visit(browser, site.url + path, options);
const meta = () => ({ ok: true, meta: { title: "Early start", description: "", imageUrl: "", date: "", dateIso: null } });
const wide = (page: Page) =>
  page.evaluate(() => {
    const canvas = Object.assign(document.createElement("canvas"), { width: 80, height: 40 });
    const context = canvas.getContext("2d")!;
    for (const [index, color] of ["red", "blue"].entries()) {
      context.fillStyle = color;
      context.fillRect(index * 40, 0, 40, 40);
    }
    return canvas.toDataURL("image/png").split(",")[1]!;
  });

describe("an iPhone with iOS 16", () => {
  /** What Safari 16.4 does not have. The build of the app is for it (`build.target` of Vite). */
  const openOld = async (path: string) => {
    const visited = await openClub("/privacy");
    await visited.page.addInitScript(() => {
      for (const name of ["showPopover", "hidePopover", "popover"]) Reflect.deleteProperty(HTMLElement.prototype, name);
      Reflect.deleteProperty(MouseEvent.prototype, "movementX");
      Reflect.deleteProperty(MouseEvent.prototype, "movementY");
      Reflect.deleteProperty(Response, "json");
    });
    await visited.page.goto(site.url + path);
    return visited;
  };

  it("shows a message and goes on", async () => {
    const { page, close } = await openOld("/crew?highlight=Leo%20Brook");
    await page.getByRole("button", { name: "Edit Leo Brook" }).click();
    await page.getByLabel("City").fill("Eilat");
    await page.getByRole("button", { name: "Update Crew Member" }).click();
    await page.getByText("Leo Brook updated").waitFor({ state: "attached" }); // Chromium hides it: its style knows popovers.
    await page.getByRole("link", { name: "Albums", exact: true }).click();
    await page.getByText("Golden hour").waitFor();
    await close();
  });

  it("keeps the club for a start without a connection", async () => {
    const { page, close } = await openOld("/crew");
    await expect.poll(() => page.evaluate(async () => Boolean(await caches.match("/club.json")))).toBe(true);
    await close();
  });

  it("cuts out the part of a face that somebody drags into the circle", async () => {
    const { page, close } = await openOld("/crew?action=add");
    await page.getByLabel("Profile Image").setInputFiles({ name: "wide.png", mimeType: "image/png", buffer: Buffer.from(await wide(page), "base64") });
    const crop = page.getByRole("dialog", { name: "Crop Profile Image" });
    const { x, y, width } = (await crop.locator(".crop").boundingBox())!;
    await page.mouse.move(x + width * 0.2, y + width / 2);
    await page.mouse.down();
    await page.mouse.move(x + width * 0.9, y + width / 2, { steps: 5 });
    await page.mouse.up();
    await crop.getByRole("button", { name: "Crop & Use" }).click();
    const [red, , blue] = await page.getByAltText("The chosen face").evaluate(async (face: HTMLImageElement) => {
      await face.decode();
      const context = Object.assign(document.createElement("canvas"), { width: 1, height: 1 }).getContext("2d")!;
      context.drawImage(face, face.naturalWidth * 0.8, face.naturalHeight / 2, 1, 1, 0, 0, 1, 1);
      return [...context.getImageData(0, 0, 1, 1).data];
    });
    expect(red).toBeGreaterThan(200); // The left half, although the middle shows both.
    expect(blue).toBeLessThan(60);
    await close();
  });
});

describe("a slow or lost connection", () => {
  it("waits for who somebody is before it asks a member to sign in", async () => {
    const { page, close } = await openClub("/memes");
    await page.getByRole("button", { name: "Menu of local-use" }).waitFor();
    await page.route("**/_kitshn/me", async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 1500));
      await route.continue();
    });
    await page.reload();
    await page.getByRole("button", { name: "Add memes" }).click();
    await page.getByRole("dialog").waitFor();
    expect(await page.getByRole("dialog").getByRole("heading").first().innerText()).toBe("Add New Meme");
    await close();
  });

  it("knows a member again when the connection comes back", async () => {
    const { page, close } = await openClub("/crew");
    await page.getByRole("button", { name: "Menu of local-use" }).waitFor();
    await expect.poll(() => page.evaluate(async () => Boolean(await caches.match("/club.json")))).toBe(true);
    const site_ = /\/_kitshn\/(me|data\/)/;
    await page.route(site_, (route) => route.abort());
    await page.reload();
    await page.getByRole("button", { name: "Sign in" }).waitFor();
    await page.unroute(site_);
    await page.evaluate(() => dispatchEvent(new Event("online")));
    await page.getByRole("button", { name: "Menu of local-use" }).waitFor();
    await close();
  });

  it("reads the link of an album again on request", async () => {
    let answers = 0;
    const { page, close } = await openClub("/albums?action=add", { hooks: { meta: () => (answers++ ? meta() : { ok: false, error: "Google Photos was busy." }) } });
    await page.getByLabel("Google Photos Album URL").fill("https://photos.app.goo.gl/MadeUpEarly");
    await page.getByText("Google Photos was busy.").waitFor();
    await page.getByRole("button", { name: "Try again" }).click();
    await page.getByText("Early start").waitFor();
    await close();
  });

  it("shows a cover that did not load once it has another address", async () => {
    const { page, close } = await openClub("/crew");
    const lost = "https://lh3.googleusercontent.com/made-up=s800-rw";
    await page.route(lost, (route) => route.abort());
    await page.getByRole("link", { name: "Albums", exact: true }).click();
    const cover = page.locator(".album-card", { hasText: "Golden hour" }).locator(".cover img");
    await expect.poll(() => cover.evaluateAll(([image]) => !image || getComputedStyle(image).visibility === "hidden")).toBe(true);
    const club = sampleClub();
    club.rows.find(({ id, collection }) => id === "ridge" && collection === "albums")!.data = { ...SAMPLE.albums.ridge[1], cover: "https://lh3.googleusercontent.com/fresh" };
    site.load(club);
    await comeBack(page);
    await expect.poll(() => cover.evaluateAll(([image]) => Boolean(image) && getComputedStyle(image!).visibility === "visible")).toBe(true);
    await close();
  });

  it("scrolls to a shared album that the last visit did not have", async () => {
    const { page, close } = await openClub("/albums", { viewport: { width: 400, height: 500 } });
    await expect.poll(() => page.evaluate(async () => Boolean(await caches.match("/club.json")))).toBe(true);
    const url = "https://photos.app.goo.gl/MadeUpOld";
    elsewhere("albums", { ...SAMPLE.albums.ridge[1], url, title: "Long ago", day: "2019-05-01" });
    await page.route(/\/_kitshn\/data\//, async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 500)); // The copy of the last visit is there first.
      await route.continue();
    });
    await page.goto(`${site.url}/albums?album=${encodeURIComponent(url)}`);
    const card = page.locator(".album-card", { hasText: "Long ago" });
    await card.waitFor();
    await expect.poll(() => card.evaluate((element) => element.getBoundingClientRect().top < innerHeight)).toBe(true);
    await close();
  });
});

it("scrolls to a shared climber in the order that a member saved", async () => {
  const club = sampleClub();
  for (let i = 0; i < 30; i++)
    club.rows.push({ collection: "crew", id: `many${i}`, data: { ...SAMPLE.crew.ari[1], name: `Climber ${i}` }, version: 1, createdBy: null, createdAt: 1, updatedAt: 1 });
  club.kv.push({ scope: `p:${MEMBER}`, key: "crew_sort", value: { sortKey: "name", sortDir: "asc" }, version: 1, updatedAt: 1, updatedBy: MEMBER });
  site.load(club);
  const { page, close } = await openClub("/crew");
  await page.route("**/_kitshn/kv/**", async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 1000));
    await route.continue();
  });
  await page.goto(`${site.url}/crew?highlight=Mina%20Vale`);
  const mina = page.locator("tr", { hasText: "Mina Vale" });
  // The saved order puts Mina last, below the screen.
  const isShown = () => mina.evaluate((row) => row.getBoundingClientRect().bottom < innerHeight + 1);
  await page.locator("th[aria-sort=ascending]", { hasText: "Name" }).waitFor();
  await expect.poll(isShown, { timeout: 8000 }).toBe(true);
  await close();
});

describe("long and large text", () => {
  it("keeps a pasted link on the page of a phone", async () => {
    const club = sampleClub();
    const link = `https://maps.example.com/${"a".repeat(150)}`;
    const ridge = club.rows.find(({ id, collection }) => id === "ridge" && collection === "locations")!;
    ridge.data = { ...ridge.data, description: link, approach: link, attributes: [{ key: "a".repeat(90), value: "b".repeat(90) }] };
    site.load(club);
    const { page, close } = await openClub("/locations", { viewport: { width: 390, height: 800 } });
    await page.getByText(link).first().waitFor();
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBe(0);
    await close();
  });

  it("keeps every column of the crew in reach on a tablet", async () => {
    const club = sampleClub();
    const mina = club.rows.find(({ id }) => id === "mina")!;
    mina.data = { ...mina.data, skills: [{ name: "Repelling anchor builder" }, { name: "x".repeat(90) }] };
    site.load(club);
    const { page, close } = await openClub("/crew", { viewport: { width: 768, height: 900 } });
    const climbs = page.getByRole("button", { name: "Climbs" });
    await climbs.waitFor();
    await page.locator(".crew").hover();
    await page.mouse.wheel(1000, 0);
    await expect.poll(() => climbs.evaluate((button) => button.getBoundingClientRect().right <= innerWidth)).toBe(true);
    await close();
  });

  it.each([[320, 16], [390, 32], [1280, 32]])("shows the whole navigation at %i pixels with a font of %i", async (width, font) => {
    const { page, close } = await openClub("/crew", { viewport: { width, height: 800 } });
    await page.getByRole("button", { name: "Menu of local-use" }).waitFor();
    await page.evaluate((size) => (document.documentElement.style.fontSize = `${size}px`), font);
    const inside = await page.locator("nav > *").evaluateAll((all) => all.every((each) => each.getBoundingClientRect().left >= 0 && each.getBoundingClientRect().right <= innerWidth));
    const covered = await page.evaluate(() => document.querySelector("nav")!.getBoundingClientRect().bottom > document.querySelector("main")!.getBoundingClientRect().top);
    expect([inside, covered]).toEqual([true, false]);
    await close();
  });
});

describe("only a keyboard", () => {
  it("selects a climber and gives the focus back after a form", async () => {
    const { page, close } = await openClub("/crew");
    await page.getByRole("button", { name: "Leo Brook", exact: true }).press("Enter");
    const edit = page.getByRole("button", { name: "Edit Leo Brook" });
    await edit.press("Enter");
    await page.getByRole("dialog").waitFor();
    await page.keyboard.press("Escape");
    await page.getByRole("dialog").waitFor({ state: "detached" });
    expect(await edit.evaluate((element) => element === document.activeElement)).toBe(true);
    await close();
  });
});

describe("two people at once", () => {
  const news = (calls: Visit["calls"]) => calls.filter(({ hook }) => hook === "notify");
  it("adds no album that somebody else added since", async () => {
    const url = "https://photos.app.goo.gl/MadeUpEarly";
    const { page, calls, close } = await openClub("/albums?action=add", { hooks: { meta } });
    await page.getByLabel("Google Photos Album URL").fill(url);
    await page.getByText("Early start").waitFor();
    await page.getByRole("dialog").getByRole("checkbox", { name: "Leo Brook" }).check();
    elsewhere("albums", { ...SAMPLE.albums.ridge[1], url, title: "Early start" });
    await page.getByRole("button", { name: "Add Album" }).click();
    await page.getByRole("alert").getByText("This album already exists.").waitFor();
    expect([site.rows("albums").filter(({ data }) => data.url === url).length, news(calls)]).toEqual([1, []]);
    await close();
  });

  it("adds no climber and no place with a name that is in use since", async () => {
    const { page, close } = await openClub("/crew?action=add");
    await page.getByLabel("Full Name").fill("Rae Park");
    elsewhere("crew", { ...SAMPLE.crew.ari[1], name: "Rae Park" });
    await page.getByRole("button", { name: "Add Crew Member" }).click();
    await page.getByRole("alert").getByText("Rae Park exists already.").waitFor();
    expect(site.rows("crew").filter(({ data }) => data.name === "Rae Park")).toHaveLength(1);

    await page.goto(`${site.url}/locations?q=Quiet%20Gully`);
    await page.getByRole("button", { name: "Add Location" }).waitFor();
    elsewhere("locations", { ...SAMPLE.locations.cove[1], name: "Quiet Gully" });
    await page.getByRole("button", { name: "Add Location" }).click();
    await expect.poll(() => page.getByRole("region", { name: "Quiet Gully", exact: true }).count()).toBe(1);
    expect(site.rows("locations").filter(({ data }) => data.name === "Quiet Gully")).toHaveLength(1);
    await close();
  });

  it("gives a climber no name that is in use since", async () => {
    const [{ page, close }, other] = await Promise.all([openClub("/crew?highlight=Leo%20Brook"), openClub("/crew?action=add")]);
    await page.getByRole("button", { name: "Edit Leo Brook" }).click();
    await other.page.getByLabel("Full Name").fill("Rae Park");
    await other.page.getByRole("button", { name: "Add Crew Member" }).click();
    await other.page.getByText("Rae Park joined the crew").waitFor();
    await page.getByLabel("Full Name").fill("Rae Park");
    await page.getByRole("button", { name: "Update Crew Member" }).click();
    await page.getByRole("alert").getByText("Rae Park exists already.").waitFor();
    await page.getByLabel("Full Name").fill("leo brook"); // Their own name is free for them.
    await page.getByRole("button", { name: "Update Crew Member" }).click();
    await page.getByText("leo brook updated").waitFor();
    expect(site.rows("crew").map(({ data }) => data.name).sort()).toEqual(["Ari Fern", "Mina Vale", "Rae Park", "leo brook"]);
    await Promise.all([close(), other.close()]);
  });

  it("gives a place no name that is in use since", async () => {
    const [{ page, close }, other] = await Promise.all([openClub("/locations"), openClub("/locations?q=Moonstone")]);
    await page.getByRole("region", { name: "Juniper Cove", exact: true }).getByRole("button", { name: "Edit" }).click();
    const editor = page.getByRole("region", { name: "Edit Juniper Cove" });
    await other.page.getByRole("button", { name: "Add Location" }).click();
    await other.page.getByRole("region", { name: "Moonstone", exact: true }).waitFor();
    await editor.getByLabel("Location name").fill("Moonstone");
    await editor.getByRole("button", { name: "Save" }).click();
    await editor.getByRole("alert").getByText("Moonstone exists already.").waitFor();
    expect(site.rows("locations").map(({ data }) => data.name).sort()).toEqual(["Juniper Cove", "Moonstone", "Sunset Ridge"]);
    await Promise.all([close(), other.close()]);
  });
});

it("empties the field of a search with Clear", async () => {
  const { page, close } = await openClub("/locations");
  await page.getByRole("button", { name: "Search locations" }).click();
  await page.getByRole("searchbox").fill("cove");
  await page.getByRole("button", { name: "Clear" }).click();
  expect(await page.getByRole("searchbox").inputValue()).toBe("");
  await close();
});

it("shows both when the city and the country have one name", async () => {
  const club = sampleClub();
  const ari = club.rows.find(({ id }) => id === "ari")!;
  ari.data = { ...ari.data, homes: ["Singapore", "Singapore"] };
  site.load(club);
  const { page, close } = await openClub("/crew");
  const home = page.locator("tr", { hasText: "Ari Fern" }).locator(".col-home");
  expect(await home.innerText()).toBe("Singapore, Singapore");
  ari.data = { ...ari.data, homes: ["Haifa"] };
  site.load(club);
  await comeBack(page);
  await expect.poll(() => home.innerText()).toBe("Haifa");
  await close();
});

it("keeps the good pictures of a choice with a broken one", async () => {
  const { page, close } = await openClub("/memes?action=add");
  await page.getByLabel("Meme Images").setInputFiles([
    { name: "good.png", mimeType: "image/png", buffer: PNG },
    { name: "broken.png", mimeType: "image/png", buffer: Buffer.from("no picture") },
  ]);
  await page.getByText("This browser cannot read broken.png").waitFor();
  await page.getByRole("button", { name: "Add Meme", exact: true }).click();
  await page.getByText("Meme added").waitFor();
  await close();
});

it("keeps the menu of a meme open when the finger goes up after a long press", async () => {
  const club = sampleClub();
  const picture = { upload: "made-up", width: 1, height: 1 };
  club.rows.push({ collection: "memes", id: "meme", data: { pictures: [picture] }, version: 1, createdBy: MEMBER, createdAt: 1, updatedAt: 1 });
  site.load(club);
  const { page, close } = await openClub("/memes", devices["iPhone 14"]);
  const { x, y, width } = (await page.locator(".meme-card").boundingBox())!;
  const phone = await page.context().newCDPSession(page);
  await phone.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: x + width / 2, y: y + 60 }] });
  await page.getByRole("dialog", { name: "Meme" }).waitFor();
  await phone.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await page.waitForTimeout(300);
  expect(await page.getByRole("dialog", { name: "Meme" }).count()).toBe(1);
  await close();
});

describe("somebody who hears the page or sees little", () => {
  it.each(["Crew", "Albums", "Locations", "Knowledge", "Memes"])("finds one main heading: %s", async (title) => {
    const { page, close } = await openClub(`/${title.toLowerCase()}`);
    await page.getByRole("heading", { level: 1, name: title, exact: true }).waitFor();
    expect(await page.getByRole("heading", { level: 1 }).count()).toBe(1);
    await close();
  });

  it("tells the place of an album from the text around it without its color", async () => {
    const { page, close } = await openClub("/albums");
    const line = page.locator(".album-date a", { hasText: "Sunset Ridge" });
    expect(await line.evaluate((link) => getComputedStyle(link).textDecorationLine)).toBe("underline");
    await close();
  });

  it("can read every badge of a climber", async () => {
    const club = sampleClub();
    const mina = club.rows.find(({ id }) => id === "mina")!;
    mina.data = { ...mina.data, achievements: [{ name: "Multi pitch" }], tags: ["Guide"] };
    site.load(club);
    const { page, close } = await openClub("/crew");
    const badges = page.locator("tr", { hasText: "Mina Vale" }).locator(".badge");
    await badges.first().waitFor();
    // The contrast of WCAG 2.2, which asks for 4.5.
    const contrasts = await badges.evaluateAll((all) => {
      const light = (color: string) => {
        const [r, g, b] = color.match(/[\d.]+/g)!.map((part) => {
          const value = Number(part) / 255;
          return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
        });
        return 0.2126 * r! + 0.7152 * g! + 0.0722 * b! + 0.05;
      };
      return all.map((badge) => {
        const { color, backgroundColor } = getComputedStyle(badge);
        return [badge.className, Math.max(light(color), light(backgroundColor)) / Math.min(light(color), light(backgroundColor))] as const;
      });
    });
    expect(new Set(contrasts.map(([kind]) => kind))).toEqual(new Set(["badge skill", "badge achievement", "badge tag", "badge place"]));
    expect(contrasts.filter(([, contrast]) => contrast < 4.5)).toEqual([]);
    await close();
  });
});
