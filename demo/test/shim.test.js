import { describe, expect, it, vi } from "vitest";
import "../shim.js";

// demo/shim.js is the classic script that the pages load first; without a window it only defines its pure helpers.
const { resolveImage, rewriteHtml, rewriteCss, isApiPath } = globalThis.__demoShim;
const ORIGIN = "https://climbing-demo.example.com";
const index = { climbers: { "Ari Levi": "/seed/images/climber/ari.webp" }, memes: { "meme-1": "/_kitshn/uploads/u1" } };

describe("the image paths of the club app's server", () => {
  it("resolve to the row's image, a sized Google Photos URL or an avatar", () => {
    expect(resolveImage("/images/climber/Ari%20Levi/face?s=64", ORIGIN, index)).toBe("/seed/images/climber/ari.webp");
    expect(resolveImage("/images/climber/Ari Levi/face", ORIGIN, index)).toBe("/seed/images/climber/ari.webp");
    expect(resolveImage("/images/meme/meme-1", ORIGIN, index)).toBe("/_kitshn/uploads/u1");
    expect(resolveImage(`${ORIGIN}/images/meme/meme-1`, ORIGIN, index)).toBe("/_kitshn/uploads/u1");
    const cover = encodeURIComponent("https://lh3.googleusercontent.com/pw/abc=w1920-h1080");
    expect(resolveImage(`/get-image?url=${cover}&w=400`, ORIGIN, index)).toBe("https://lh3.googleusercontent.com/pw/abc=s400-rw");
    expect(resolveImage(`/get-image?url=${cover}`, ORIGIN, index)).toBe("https://lh3.googleusercontent.com/pw/abc=s800-rw");
  });

  it("give a climber without a face an initials avatar, and an unknown meme a broken image for its onerror", () => {
    expect(decodeURIComponent(resolveImage("/images/climber/Bo%20Cohen/face", ORIGIN, index))).toContain(">BC</text>");
    expect(resolveImage("/api/profile-picture/p-1", ORIGIN, index)).toMatch(/^data:image\/svg\+xml,/);
    expect(resolveImage("/images/meme/gone", ORIGIN, index)).toBe("data:image/gif;base64,");
  });

  it("leave every other URL alone", () => {
    for (const url of ["/static/favicon/favicon.ico", "/seed/images/climber/ari.webp", "https://example.com/images/meme/1", "/_kitshn/uploads/u1"])
      expect(resolveImage(url, ORIGIN, index)).toBeNull();
  });

  it("are replaced in HTML before the browser parses it, with no referrer for Google Photos", () => {
    const html = `<img src="/images/climber/Ari Levi/face" class="crew-face"><img class="x" src='/get-image?url=${encodeURIComponent("https://lh3.googleusercontent.com/a")}&amp;w=400'><a href="/images/meme/1">`;
    expect(rewriteHtml(html, ORIGIN, index)).toBe(
      `<img src="/seed/images/climber/ari.webp" class="crew-face"><img class="x" referrerpolicy="no-referrer" src='https://lh3.googleusercontent.com/a=s400-rw'><a href="/images/meme/1">`,
    );
    expect(rewriteCss('url("/api/profile-picture/p-1")', ORIGIN, index)).toMatch(/^url\("data:image\/svg\+xml,[^"]+"\)$/);
  });
});

describe("the requests that the shim answers", () => {
  it("are the API, the album preview and the old image paths", () => {
    expect(["/api/crew", "/api/albums/enriched", "/get-meta", "/images/meme/1", "/albums/static/albums.json"].every(isApiPath)).toBe(true);
    expect(["/_kitshn/data/crew", "/static/js/api.js", "/get-metadata", "/crew"].some(isApiPath)).toBe(false);
  });
});

describe("face resize", () => {
  it.each(["image/png", "image/webp", null])("handles %s from the canvas and always releases the bitmap", async type => {
    const bitmap = { width: 1024, height: 512, close: vi.fn() };
    const canvas = {
      getContext: () => ({ drawImage() {} }),
      toBlob: done => done(type && new Blob(["face"], { type })),
    };
    vi.stubGlobal("createImageBitmap", async () => bitmap);
    vi.stubGlobal("document", { createElement: () => canvas });
    try {
      const result = globalThis.__demoShim.shrinkFace({ name: "photo.jpg" });
      if (type) expect(await result).toMatchObject({ name: "photo." + type.split("/")[1], type });
      else await expect(result).rejects.toThrow("Could not resize");
      expect(bitmap.close).toHaveBeenCalledTimes(1);
      expect(canvas).toMatchObject({ width: 256, height: 128 });
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
