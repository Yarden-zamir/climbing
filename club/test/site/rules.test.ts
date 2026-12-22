/**
 * Asks kitshn itself what each kind of visitor may do, and compares the answer with what the pages offer. The requests go
 * straight to the site, as from somebody who writes their own.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { mayAdd, mayAdminister, mayChange, type Visitor } from "../../src/model/access";
import { sampleClub } from "../support/sample";
import { serveApp, startSite, type Identity, type LocalSite } from "../support/site";

const IDENTITIES: Identity[] = ["anonymous", "view", "use", "owner"];
let app: Awaited<ReturnType<typeof serveApp>>;
const sites = {} as Record<Identity, LocalSite>;
beforeAll(async () => {
  app = await serveApp();
  await Promise.all(IDENTITIES.map(async (identity) => (sites[identity] = await startSite(identity, app))));
});
afterAll(async () => {
  await Promise.all(Object.values(sites).map((site) => site.stop()));
  await app?.stop();
});

describe.each(IDENTITIES)("%s", (identity) => {
  let visitor: Visitor;
  const ask = (method: string, path: string, body?: unknown, headers = {}) =>
    fetch(`${sites[identity].url}/_kitshn/${path}`, {
      method,
      headers: { origin: sites[identity].url, "x-kitshn-requested": "1", "content-type": "application/json", ...headers },
      ...(body === undefined ? {} : { body: body instanceof Uint8Array ? new Blob([body as BlobPart]) : JSON.stringify(body) }),
    });
  /** Whether the site did it. Anything but a clear yes or a clear no fails the test. */
  const allowed = async (...request: Parameters<typeof ask>) => {
    const { status } = await ask(...request);
    expect([200, 201, 204, 401, 403]).toContain(status);
    return status < 300;
  };
  beforeAll(async () => {
    sites[identity].load(sampleClub());
    visitor = (await (await ask("GET", "me")).json()) as Visitor;
  });

  it("is who the test thinks", () => {
    expect([visitor.signedIn, mayAdd(visitor), mayAdminister(visitor)]).toEqual({
      anonymous: [false, false, false],
      view: [true, false, false],
      use: [true, true, false],
      owner: [true, true, true],
    }[identity]);
  });

  it.each(["crew", "albums", "locations", "memes", "catalog"])("reads %s", async (name) => {
    expect(await allowed("GET", `data/${name}`)).toBe(true);
  });

  it.each([
    ["crew", { name: "Rae Park" }],
    ["albums", { url: "https://photos.app.goo.gl/MadeUpNew", title: "New" }],
    ["locations", { name: "Moonstone" }],
    ["memes", { pictures: [] }],
  ])("adds to %s as the pages offer it", async (name, data) => {
    expect(await allowed("POST", `data/${name}`, data)).toBe(mayAdd(visitor));
  });

  it("changes and deletes the things that the pages offer to change", async () => {
    const rows = ["crew", "albums", "locations"].flatMap((name) => sites[identity].rows(name));
    expect(new Set(rows.map((row) => row.createdBy)).size).toBeGreaterThan(2);
    for (const row of rows) {
      const path = `data/${row.collection}/${row.id}`;
      const may = mayChange(visitor, row);
      expect(await allowed("PATCH", path, { note: "changed" }), `change ${path}`).toBe(may);
      expect(await allowed("DELETE", path), `delete ${path}`).toBe(may);
    }
  });

  it("lets nobody take over a thing or write in the name of somebody else", async () => {
    if (!mayAdd(visitor)) return;
    const { id } = (await (await ask("POST", "data/crew", { name: "Nico Lake", createdBy: "somebody" })).json()) as { id: string };
    expect(sites[identity].rows("crew").find((row) => row.id === id)?.createdBy).toBe(visitor.principalId);
  });

  it("changes the catalog only as an administrator", async () => {
    expect(await allowed("POST", "data/catalog", { kind: "skill", name: "Anchors" })).toBe(mayAdminister(visitor));
    expect(await allowed("PATCH", "data/catalog/belay", { name: "Belaying" })).toBe(mayAdminister(visitor));
    expect(await allowed("DELETE", "data/catalog/belay")).toBe(mayAdminister(visitor));
  });

  it("may ask to join, and only administrators read who asked", async () => {
    expect(await allowed("POST", "data/requests", { email: "new@example.com" })).toBe(true);
    expect((await ask("POST", "data/requests", { email: "new@example.com", name: "x" })).status).toBe(400);
    expect(await allowed("GET", "data/requests")).toBe(mayAdminister(visitor));
    const [request] = sites[identity].rows("requests");
    expect(await allowed("PATCH", `data/requests/${request!.id}`, { email: "other@example.com" })).toBe(false);
    expect(await allowed("DELETE", `data/requests/${request!.id}`)).toBe(mayAdminister(visitor));
  });

  it("keeps a preference only for a member", async () => {
    expect(await allowed("PUT", "kv/me/crew_sort", { sortKey: "name", sortDir: "asc" })).toBe(mayAdd(visitor));
  });

  it("uploads a picture only as a member, and keeps one that a row shows", async () => {
    const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
    const response = await ask("POST", "uploads", new Uint8Array(png), { "content-type": "image/png", "x-kitshn-filename": "face.png" });
    expect(response.ok).toBe(mayAdd(visitor));
    if (!response.ok) return;
    const { id, url } = (await response.json()) as { id: string; url: string };
    const row = (await (await ask("POST", "data/memes", { pictures: [{ upload: id, url }] })).json()) as { id: string };
    expect((await ask("DELETE", `uploads/${id}`)).status).toBe(409);
    expect(await allowed("DELETE", `data/memes/${row.id}`)).toBe(true);
    expect(await allowed("DELETE", `uploads/${id}`)).toBe(true);
  });

  // `kitshn try` runs no Worker: it answers 501 to somebody whom it would let through.
  it("calls the Worker as a member, and announces as an administrator", async () => {
    const reaches = async (hook: string) => (await ask("POST", `hook/${hook}`, {})).status === 501;
    for (const hook of ["meta", "push", "notify"]) expect(await reaches(hook), hook).toBe(mayAdd(visitor));
    expect(await reaches("broadcast")).toBe(mayAdminister(visitor));
  });
});
