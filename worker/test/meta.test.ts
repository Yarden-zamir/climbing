import { describe, expect, it } from "vitest";
import { normalizeAlbumDate, parseAlbumDate } from "../src/dates.ts";
import { fetchMeta, fullSizeImage, parseMeta, type Fetcher } from "../src/meta.ts";

// The page of tests/conftest.py (fake_album_html), with an entity in the title.
const albumHtml = (title = "Test &amp; Album", date = "Sep 27, 2025") =>
  `<html><head><title>${title} · ${date}</title>` +
  `<meta property="og:title" content="${title} · ${date}">` +
  '<meta property="og:description" content="Great day out">' +
  '<meta property="og:image" content="https://lh3.googleusercontent.com/pw/abc=w1200-h630-p-k-no">' +
  "</head><body></body></html>";

const NOW = new Date("2025-10-01T12:00:00Z");

describe("parseMeta", () => {
  it("reads the album fields as parse_meta_tags does", async () => {
    expect(await parseMeta(albumHtml(), "https://photos.app.goo.gl/x", NOW)).toEqual({
      title: "Test & Album",
      description: "Great day out",
      imageUrl: "https://lh3.googleusercontent.com/pw/abc=s0",
      url: "https://photos.app.goo.gl/x",
      date: "Sep 27, 2025",
      dateIso: "2025-09-27",
    });
  });

  it("adds the year that Google Photos leaves out", async () => {
    const meta = await parseMeta(albumHtml("Crag day", "Saturday, Sep 27"), "https://photos.app.goo.gl/x", NOW);
    expect(meta.date).toBe("Saturday, Sep 27, 2025");
    expect(meta.dateIso).toBe("2025-09-27");
  });

  it("falls back to the page title and the default description", async () => {
    const meta = await parseMeta("<html><head><title>Only a title</title></head></html>", "https://x", NOW);
    expect(meta).toMatchObject({ title: "Only a title", description: "No description available.", date: "", imageUrl: "" });
    expect((await parseMeta("<html></html>", "https://x", NOW)).title).toBe("Untitled");
  });
});

describe("fullSizeImage", () => {
  it("swaps the size suffix for =s0", () => {
    expect(fullSizeImage("https://lh3.googleusercontent.com/pw/a=w600-h315")).toBe("https://lh3.googleusercontent.com/pw/a=s0");
    expect(fullSizeImage("https://lh3.googleusercontent.com/pw/a=wide=w600")).toBe("https://lh3.googleusercontent.com/pw/a=wide=s0");
    expect(fullSizeImage("https://lh3.googleusercontent.com/pw/a")).toBe("https://lh3.googleusercontent.com/pw/a");
  });
});

describe("album dates (dates.py)", () => {
  it.each([
    ["Sep 27, 2025", "2025-09-27"],
    ["27 September 2025", "2025-09-27"],
    ["Sept 3, 2024", "2024-09-03"],
    ["Dec 27 – 28, 2024", "2024-12-27"],
    ["Friday, Dec 27, 2024 📸 12 photos", "2024-12-27"],
    ["Sep 27", "2025-09-27"],
    ["Dec 20", "2024-12-20"], // after the reference, so the year before
    ["not a date", null],
    ["Feb 30, 2025", null],
  ])("parses %s", (text, iso) => {
    expect(parseAlbumDate(text, NOW)).toBe(iso);
  });

  it("normalizes a yearless date and keeps a dated one", () => {
    expect(normalizeAlbumDate("Dec 20", NOW)).toBe("Dec 20, 2024");
    expect(normalizeAlbumDate("Sep 27, 2025", NOW)).toBe("Sep 27, 2025");
  });
});

describe("fetchMeta", () => {
  const recorder = (answers: Record<string, () => Response>) => {
    const calls: string[] = [];
    const fetcher: Fetcher = async (input, init) => {
      calls.push(input);
      expect(init.redirect).toBe("manual");
      const answer = answers[input];
      if (answer === undefined) throw new Error(`unexpected fetch of ${input}`);
      return answer();
    };
    return { calls, fetcher };
  };

  it("follows a short link to the album page", async () => {
    const { calls, fetcher } = recorder({
      "https://photos.app.goo.gl/abc": () =>
        new Response(null, { status: 302, headers: { location: "https://photos.google.com/share/AF1" } }),
      "https://photos.google.com/share/AF1": () => new Response(albumHtml(), { headers: { "content-type": "text/html" } }),
    });
    const result = await fetchMeta("https://photos.app.goo.gl/abc", fetcher, NOW);
    expect(calls).toEqual(["https://photos.app.goo.gl/abc", "https://photos.google.com/share/AF1"]);
    expect(result).toMatchObject({ ok: true, meta: { title: "Test & Album", url: "https://photos.app.goo.gl/abc" } });
  });

  it("never fetches a redirect to a private address", async () => {
    const { calls, fetcher } = recorder({
      "https://photos.app.goo.gl/abc": () =>
        new Response(null, { status: 301, headers: { location: "https://169.254.169.254/latest/meta-data/" } }),
    });
    const result = await fetchMeta("https://photos.app.goo.gl/abc", fetcher, NOW);
    expect(calls).toEqual(["https://photos.app.goo.gl/abc"]);
    expect(result).toEqual({ ok: false, status: 400, error: "A private, loopback or link-local address is not fetched." });
  });

  it("fetches nothing for a URL outside Google Photos", async () => {
    const { calls, fetcher } = recorder({});
    expect(await fetchMeta("https://example.com/", fetcher)).toMatchObject({ ok: false, status: 400 });
    expect(await fetchMeta("not a url", fetcher)).toMatchObject({ ok: false, status: 400 });
    expect(calls).toEqual([]);
  });

  it("stops after five redirects", async () => {
    const loop = () => new Response(null, { status: 302, headers: { location: "https://photos.google.com/loop" } });
    const { calls, fetcher } = recorder({ "https://photos.google.com/loop": loop });
    expect(await fetchMeta("https://photos.google.com/loop", fetcher)).toMatchObject({ ok: false, status: 502 });
    expect(calls).toHaveLength(6);
  });

  it("returns a readable failure if the album stream stops after headers", async () => {
    const interrupted = new ReadableStream<Uint8Array>({
      pull(controller) { controller.error(new Error("connection closed")); },
    });
    const result = await fetchMeta("https://photos.google.com/share/test", async () => new Response(interrupted), NOW);
    expect(result).toEqual({ ok: false, status: 502, error: "Could not finish reading the Google Photos page." });
  });

  it("names the reason of an upstream refusal", async () => {
    const { fetcher } = recorder({ "https://photos.google.com/gone": () => new Response("", { status: 404 }) });
    expect(await fetchMeta("https://photos.google.com/gone", fetcher)).toEqual({
      ok: false,
      status: 404,
      error: "Google Photos returned not found; the album or image no longer exists",
    });
  });
});
