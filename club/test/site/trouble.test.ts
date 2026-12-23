/** What must not get lost while somebody works: the changes of others, the text in an open form, and what a photo tells. */
import { readFileSync } from "node:fs";
import type { Browser, Page } from "playwright";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { comeBack, confirm, endSession, launch, PNG, visit } from "../support/browser";
import { MEMBER, sampleClub } from "../support/sample";
import { serveApp, startSite, type LocalSite } from "../support/site";

let app: Awaited<ReturnType<typeof serveApp>>, browser: Browser, site: LocalSite, administrators: LocalSite, guests: LocalSite;
beforeAll(async () => {
  [app, browser] = await Promise.all([serveApp(), launch()]);
  [site, administrators, guests] = await Promise.all([startSite("use", app), startSite("owner", app), startSite("anonymous", app)]);
});
afterAll(async () => {
  await browser?.close();
  await Promise.all([site?.stop(), administrators?.stop(), guests?.stop()]);
  await app?.stop();
});
beforeEach(() => {
  for (const each of [site, administrators, guests]) each.load(sampleClub());
});

const byId = (collection: string, id: string) => site.rows(collection).find((row) => row.id === id);
/** Somebody else changes a row, or deletes it with null. */
function elsewhere(collection: string, id: string, change: object | null) {
  const club = sampleClub();
  const index = club.rows.findIndex((row) => row.collection === collection && row.id === id);
  if (change) club.rows[index]!.data = { ...club.rows[index]!.data, ...change };
  else club.rows.splice(index, 1);
  site.load(club);
}
const openPlace = async (page: Page) => {
  await page.getByRole("region", { name: "Juniper Cove", exact: true }).getByRole("button", { name: "Edit" }).click();
  return page.getByRole("region", { name: "Edit Juniper Cove" });
};

describe("a change of somebody else", () => {
  it("stays when a place was open before it, and the next try works", async () => {
    const { page, close } = await visit(browser, `${site.url}/locations`);
    const editor = await openPlace(page);
    await editor.getByLabel("Description").fill("My text");
    elsewhere("locations", "cove", { approach: "Walk past the jetty." });
    await comeBack(page);
    await page.waitForResponse(/data\/locations/);
    await editor.getByRole("button", { name: "Save" }).click();
    await editor.getByText("Somebody changed this in the meantime").waitFor();
    expect(byId("locations", "cove")!.data).toMatchObject({ description: "", approach: "Walk past the jetty." });

    await editor.getByRole("button", { name: "Cancel" }).click();
    await openPlace(page);
    expect(await editor.getByLabel("Approach").inputValue()).toBe("Walk past the jetty.");
    await editor.getByLabel("Description").fill("My text");
    await editor.getByRole("button", { name: "Save" }).click();
    await page.getByText("Juniper Cove updated").waitFor();
    expect(byId("locations", "cove")!.data).toMatchObject({ description: "My text", approach: "Walk past the jetty." });
    await close();
  });

  it("stays when a climber was open before it, and the next try works", async () => {
    const { page, close } = await visit(browser, `${site.url}/crew?highlight=Leo%20Brook`);
    const edit = page.getByRole("button", { name: /^Edit Leo/ });
    await edit.click();
    const form = page.getByRole("dialog", { name: "Edit Crew Member" });
    await form.getByLabel("City").fill("Eilat");
    // The new name also takes the climber out of the selection behind the form.
    elsewhere("crew", "leo", { name: "Leo B", homes: ["Haifa"] });
    await comeBack(page);
    await page.getByRole("cell", { name: "Leo B", exact: true }).waitFor();
    await form.getByRole("button", { name: "Update Crew Member" }).click();
    await form.getByText("Somebody changed this in the meantime").waitFor();
    expect(byId("crew", "leo")!.data).toMatchObject({ name: "Leo B", homes: ["Haifa"] });

    await form.getByRole("button", { name: "Close" }).click();
    await page.getByRole("cell", { name: "Leo B", exact: true }).click();
    await edit.click();
    expect(await form.getByLabel("City").inputValue()).toBe("Haifa");
    await form.getByLabel("City").fill("Eilat");
    await form.getByRole("button", { name: "Update Crew Member" }).click();
    await page.getByText("Leo B updated").waitFor();
    expect(byId("crew", "leo")!.data).toMatchObject({ name: "Leo B", homes: ["Eilat"] });
    await close();
  });

  it("shows after a refusal, without a return to the window", async () => {
    const { page, close } = await visit(browser, `${site.url}/albums`);
    await page.getByRole("button", { name: "Edit albums" }).click();
    await page.getByRole("button", { name: "Sea breeze" }).click();
    const form = page.getByRole("dialog", { name: "Edit Album" });
    elsewhere("albums", "cove", { crew: ["ari"] });
    await form.getByRole("checkbox", { name: "Leo Brook" }).check();
    await form.getByRole("button", { name: "Update Album" }).click();
    await form.getByText("Somebody changed this in the meantime").waitFor();
    await form.getByRole("button", { name: "Close" }).click();
    await page.getByRole("button", { name: "Sea breeze" }).click();
    expect(await form.getByRole("checkbox", { checked: true }).count()).toBe(2); // Ari and the place.
    await form.getByRole("checkbox", { name: "Leo Brook" }).check();
    await form.getByRole("button", { name: "Update Album" }).click();
    await page.getByText("Sea breeze updated").waitFor();
    expect(byId("albums", "cove")!.data.crew).toEqual(["ari", "leo"]);

    await page.getByRole("button", { name: "Sea breeze" }).click();
    elsewhere("albums", "cove", null);
    await form.getByRole("button", { name: "Update Album" }).click();
    await form.getByText("Somebody removed this in the meantime").waitFor();
    await form.getByRole("button", { name: "Close" }).click();
    expect(await page.getByRole("button", { name: "Sea breeze" }).count()).toBe(0);
    await close();
  });

  it("stays when somebody notes what a climber learned", async () => {
    const meta = () => ({ ok: true, meta: { title: "Morning light", description: "", imageUrl: "", date: "", dateIso: null } });
    const { page, close } = await visit(browser, `${site.url}/albums?action=add`, { hooks: { meta } });
    const form = page.getByRole("dialog", { name: "Add New Album" });
    await form.getByLabel("Google Photos Album URL").fill("https://photos.app.goo.gl/MadeUpNew");
    await form.getByText("Album found").waitFor();
    await form.getByRole("checkbox", { name: "Leo Brook" }).check();
    await form.getByTitle("Did Leo Brook learn something new?").click();
    await page.getByRole("dialog").last().getByRole("button", { name: "Multi pitch" }).click();
    await page.getByRole("dialog").last().getByRole("button", { name: "Done" }).click();
    elsewhere("crew", "leo", { skills: [{ name: "Belay" }, { name: "Climber" }] });
    await form.getByRole("button", { name: "Add Album" }).click();
    await page.getByText("⚡ Learned: Leo Brook: Multi pitch").waitFor();
    expect(byId("crew", "leo")!.data).toMatchObject({ skills: [{ name: "Belay" }, { name: "Climber" }], achievements: [{ name: "Multi pitch" }] });
    await close();
  });
});

/** Somebody taps a notification. Only the browser can do that, so this calls the worker, and lists the new windows it asks for. */
const tapNotification = async (page: Page, url: string) => {
  const worker = page.context().serviceWorkers()[0] ?? (await page.context().waitForEvent("serviceworker"));
  return worker.evaluate(async (url) => {
    const self = globalThis as unknown as ServiceWorkerGlobalScope;
    const opened: string[] = [];
    self.clients.openWindow = async (address) => (opened.push(new URL(address).pathname), null);
    WindowClient.prototype.focus = async function () { return this; };
    let work: Promise<unknown> | undefined;
    self.dispatchEvent(Object.assign(new ExtendableEvent("notificationclick"), {
      notification: { close() {}, data: { url } },
      waitUntil: (promise: Promise<unknown>) => (work = promise),
    }));
    await work;
    return opened;
  }, url);
};

describe("an open form", () => {
  it("keeps its text when somebody taps a notification", async () => {
    const { page, close } = await visit(browser, `${site.url}/crew?action=add`, { serviceWorkers: "allow" });
    await page.evaluate(async () => {
      await navigator.serviceWorker.ready;
      while (!navigator.serviceWorker.controller) await new Promise((resolve) => setTimeout(resolve, 20));
    });
    const name = page.getByLabel("Full Name");
    await name.fill("Rae Park");
    expect(await tapNotification(page, "/memes")).toEqual(["/memes"]);
    expect(await name.inputValue()).toBe("Rae Park");
    await page.getByRole("button", { name: "Close" }).click();
    await expect.poll(() => page.evaluate(async () => (await navigator.locks.query()).held!.length)).toBe(0);
    expect(await tapNotification(page, "/memes")).toEqual([]);
    await page.getByText("No memes yet").waitFor();
    await close();
  });

  it.each([
    { path: "/crew?action=add", form: "Add New Crew Member", field: "Full Name", text: "Rae Park", submit: "Add Crew Member" },
    { path: "/albums?action=add", form: "Add New Album", field: "Name of the new location", text: "Moonstone", submit: "Add" },
  ])("keeps its text when the session ends: $form", async ({ path, form: title, field, text, submit }) => {
    const { page, close } = await visit(browser, site.url + path);
    const form = page.getByRole("dialog", { name: title });
    if (path.startsWith("/albums")) await form.getByRole("button", { name: "Add new location…" }).click();
    await form.getByLabel(field).fill(text);
    const signInAgain = await endSession(page);
    await page.getByText("You are not signed in any more.").first().waitFor();
    await form.getByRole("button", { name: submit, exact: true }).click();
    await form.getByText("What you typed stays here").waitFor();
    expect(await form.getByRole("link", { name: "Sign in" }).getAttribute("href")).toMatch(/^\/_kitshn\/login/);
    expect(await form.getByLabel(field).inputValue()).toBe(text);

    await signInAgain();
    await comeBack(page);
    await expect.poll(() => page.locator(".note").count()).toBe(0);
    await form.getByRole("button", { name: submit, exact: true }).click();
    await expect.poll(() => [...site.rows("crew"), ...site.rows("locations")].find((row) => row.data.name === text)?.createdBy).toBe(MEMBER);
    await close();
  });

  it("saves for somebody who signed in again and presses before the site has said who they are", async () => {
    const { page, close } = await visit(browser, `${site.url}/albums`);
    await page.getByRole("button", { name: "Edit albums" }).click();
    await page.getByRole("button", { name: "Sea breeze" }).click();
    const form = page.getByRole("dialog", { name: "Edit Album" });
    await form.getByRole("checkbox", { name: "Leo Brook" }).check();
    const signInAgain = await endSession(page);
    const update = form.getByRole("button", { name: "Update Album" });
    await update.click();
    await form.getByText("What you typed stays here").waitFor();

    await signInAgain();
    let answer!: () => void;
    const held = new Promise<void>((resolve) => (answer = resolve));
    await page.route("**/_kitshn/me", async (route) => (await held, route.continue()));
    await comeBack(page);
    await update.click();
    answer();
    await page.getByText("Sea breeze updated").waitFor();
    expect(byId("albums", "cove")!.data.crew).toContain("leo");
    await close();
  });

  it("keeps the chosen pictures of memes when the session ends", async () => {
    const { page, close } = await visit(browser, `${site.url}/memes?action=add`);
    await page.getByLabel("Meme Images").setInputFiles({ name: "picture.png", mimeType: "image/png", buffer: PNG });
    await page.getByRole("img", { name: "Chosen meme" }).waitFor();
    await endSession(page);
    await page.getByRole("button", { name: "Add Meme", exact: true }).click();
    await page.getByRole("dialog").getByText("What you typed stays here").waitFor();
    expect(await page.getByRole("img", { name: "Chosen meme" }).count()).toBe(1);
    await close();
  });

  it("stays for a climber and a place when the session ends or somebody deletes them", async () => {
    const { page, close } = await visit(browser, `${site.url}/crew?highlight=Leo%20Brook`);
    await page.getByRole("button", { name: "Edit Leo Brook" }).click();
    await page.getByLabel("City").fill("Eilat");
    elsewhere("crew", "leo", null);
    await comeBack(page);
    await expect.poll(() => page.getByRole("cell", { name: "Leo Brook" }).count()).toBe(0);
    await page.getByRole("button", { name: "Update Crew Member" }).click();
    await page.getByRole("dialog").getByText("Somebody removed this in the meantime").waitFor();
    expect(await page.getByLabel("City").inputValue()).toBe("Eilat");

    await page.goto(`${site.url}/locations`);
    const editor = await openPlace(page);
    await editor.getByLabel("Description").fill("My text");
    await endSession(page);
    await page.locator(".note").waitFor();
    await editor.getByRole("button", { name: "Save" }).click();
    await editor.getByText("What you typed stays here").waitFor();
    expect(await editor.getByLabel("Description").inputValue()).toBe("My text");
    await close();
  });

  it("stays for an administrator who comes back to the window", async () => {
    const { page, close } = await visit(browser, `${administrators.url}/admin`);
    await page.getByRole("tab", { name: "Notifications" }).click();
    await page.getByLabel("Title").fill("Meeting");
    await comeBack(page);
    await page.waitForResponse(/data\/crew/);
    expect(await page.getByLabel("Title").inputValue()).toBe("Meeting");
    await endSession(page);
    await page.locator(".note").waitFor();
    expect(await page.getByLabel("Title").inputValue()).toBe("Meeting");
    await close();
  });

  it("stays when a part of the app did not load", async () => {
    const { page, close } = await visit(browser, `${site.url}/locations`);
    await page.route(/emoji-picker.*\.js/, (route) => route.fulfill({ status: 404, body: "" }));
    const editor = await openPlace(page);
    await editor.getByLabel("Description").fill("My text");
    await editor.getByTitle("Choose icon").click();
    await editor.getByText("This part of the app did not load").waitFor();
    expect(await editor.getByLabel("Description").inputValue()).toBe("My text");
    await editor.getByTitle("Water").click(); // The usual icons still work.
    await close();
  });
});

describe("a picture", () => {
  const PLACE = "Exif\0\0 made-up place of the photo";
  /** A photo with a note in its EXIF part, as a phone writes the place where it was taken. */
  const photo = async (page: Page) => {
    const base64 = await page.evaluate(() => {
      const canvas = Object.assign(document.createElement("canvas"), { width: 40, height: 30 });
      canvas.getContext("2d")!.fillRect(0, 0, 40, 30);
      return canvas.toDataURL("image/jpeg").split(",")[1]!;
    });
    const jpeg = Buffer.from(base64, "base64");
    const length = Buffer.alloc(2);
    length.writeUInt16BE(PLACE.length + 2);
    return Buffer.concat([jpeg.subarray(0, 2), Buffer.from([0xff, 0xe1]), length, Buffer.from(PLACE, "latin1"), jpeg.subarray(2)]);
  };

  it("leaves without the place where somebody took it, whatever its name says", async () => {
    const { page, close } = await visit(browser, `${site.url}/memes?action=add`);
    const buffer = await photo(page);
    expect(buffer.includes(PLACE, 0, "latin1")).toBe(true);
    const sent: Buffer[] = [];
    page.on("request", (request) => request.method() === "POST" && request.url().endsWith("/_kitshn/uploads") && sent.push(request.postDataBuffer()!));
    await page.getByLabel("Meme Images").setInputFiles([
      { name: "photo.jpg", mimeType: "image/jpeg", buffer },
      { name: "photo.gif", mimeType: "image/gif", buffer },
    ]);
    await page.getByRole("button", { name: "Add 2 Memes" }).click();
    await page.getByText("2 memes added").waitFor();
    expect(sent.map((file) => file.length > 0 && file.includes(PLACE, 0, "latin1"))).toEqual([false, false]);
    expect(site.rows("memes")[0]!.data.pictures).toMatchObject([{ width: 40, height: 30 }]);
    await close();
  });

  it("stays as it is when it is a GIF, because it may move", async () => {
    const gif = Buffer.from("R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7", "base64");
    const { page, close } = await visit(browser, `${site.url}/memes?action=add`);
    await page.getByLabel("Meme Images").setInputFiles({ name: "moves.gif", mimeType: "image/gif", buffer: gif });
    const upload = page.waitForRequest((request) => request.method() === "POST" && request.url().endsWith("/_kitshn/uploads"));
    await page.getByRole("button", { name: "Add Meme", exact: true }).click();
    expect((await upload).postDataBuffer()).toEqual(gif);
    await page.getByText("Meme added").waitFor();
    await close();
  });

  it("can be read for a while after the click on Download", async () => {
    const { page, close } = await visit(browser, `${site.url}/memes?action=add`);
    await page.getByLabel("Meme Images").setInputFiles({ name: "picture.png", mimeType: "image/png", buffer: PNG });
    await page.getByRole("button", { name: "Add Meme", exact: true }).click();
    await page.getByText("Meme added").waitFor();
    await page.evaluate(() => {
      const create = URL.createObjectURL;
      URL.createObjectURL = (file) => (document.title = create.call(URL, file));
    });
    await page.getByRole("button", { name: "Meme options" }).click();
    const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Download" }).click()]);
    expect(readFileSync(await download.path()).length).toBeGreaterThan(0);
    await page.waitForTimeout(500);
    expect(await page.evaluate(async () => (await fetch(document.title)).ok)).toBe(true);
    await close();
  });
});

describe("what the old app had", () => {
  it.each([
    { path: "/albums", form: "Add New Album" },
    { path: "/memes", form: "Add New Meme" },
  ])("leads from a shortcut to the sign-in and then to the form: $form", async ({ path, form }) => {
    const guest = await visit(browser, `${guests.url}${path}?action=add`);
    await guest.page.getByRole("dialog", { name: "Sign in to do that" }).waitFor();
    const signIn = guest.page.waitForRequest((request) => new URL(request.url()).pathname === "/_kitshn/login");
    await guest.page.getByRole("dialog").getByRole("button", { name: "Sign in" }).click();
    const next = new URL((await signIn).url()).searchParams.get("next")!;
    expect(next).toBe(`${path}?action=add`);
    await guest.close();
    const member = await visit(browser, site.url + next);
    await member.page.getByRole("dialog", { name: form }).waitFor();
    await member.close();
  });

  it("sorts by who is new, and finds the way back to that order", async () => {
    const { page, close } = await visit(browser, `${guests.url}/crew`);
    const names = () => page.locator(".col-name").allTextContents();
    await page.getByRole("button", { name: /^Name/ }).click();
    await expect.poll(names).toEqual(["Mina Vale", "Leo Brook", "Ari Fern"]);
    await page.getByRole("button", { name: /^New/ }).click();
    await expect.poll(names).toEqual(["Ari Fern", "Mina Vale", "Leo Brook"]);
    expect(await page.locator(".col-new").allTextContents()).toEqual(["Yes", "No", "No"]);
    await close();
  });

  it("shares a place with the link that selects it", async () => {
    const { page, close } = await visit(browser, `${guests.url}/locations`);
    const link = (await page.getByRole("region", { name: "Sunset Ridge" }).getByRole("link", { name: "WhatsApp" }).getAttribute("href"))!;
    const shared = new URL(link).searchParams.get("text")!;
    expect(shared).toBe(`${guests.url}/locations?highlight=Sunset%20Ridge`);
    await page.goto(shared);
    await page.locator("section.location.selected", { hasText: "Sunset Ridge" }).waitFor();
    expect(await page.locator("section.location").count()).toBe(2);
    await close();
  });

  it("adds no place twice when a search misses the one that is there", async () => {
    const { page, close } = await visit(browser, `${site.url}/locations?q=juniper-cove`);
    await page.getByRole("button", { name: "Add Location" }).click();
    await page.getByText("juniper-cove exists already.").waitFor();
    expect(site.rows("locations")).toHaveLength(2);
    await close();
  });
});

it("deletes no place that somebody changed since the question", async () => {
  const { page, close } = await visit(browser, `${site.url}/locations`);
  await page.getByRole("region", { name: "Juniper Cove" }).getByRole("button", { name: "Delete" }).click();
  elsewhere("locations", "cove", { description: "New text" });
  await comeBack(page);
  await page.getByText("New text").waitFor();
  await confirm(page);
  await page.getByRole("dialog").getByText("Somebody changed this in the meantime").waitFor();
  expect(byId("locations", "cove")).toBeDefined();
  await close();
});
