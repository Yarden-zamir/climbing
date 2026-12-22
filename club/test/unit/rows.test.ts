import { expect, it } from "vitest";
import { isAlbumLink, readers } from "../../src/model/rows";
import { pictureUrl } from "../../src/pictures";

const picture = { upload: "3f0c7e52-1b2a-4c3d-8e4f-5a6b7c8d9e0f", width: 2, height: 1 };

it("keeps what is right and drops the rest of a row", () => {
  expect(readers.crew({ name: "Mina", homes: ["Haifa", 7], skills: [{ name: "Belay", album: "a" }, { name: 1 }, null], tags: "x", face: picture })).toEqual({
    name: "Mina", homes: ["Haifa"], skills: [{ name: "Belay", album: "a" }], achievements: [], tags: [], face: picture,
  });
  expect(readers.locations({ name: "Cove", markers: [{ lat: 1, lng: 2 }, { lat: "1", lng: 2 }, { lat: Infinity, lng: 2 }], attributes: [{ key: "Kids" }] })).toEqual({
    name: "Cove", description: "", approach: "", markers: [{ emoji: "📍", label: "", lat: 1, lng: 2 }], attributes: [{ key: "Kids", value: "" }],
  });
});

it("shows nothing for a row that has no name, link or picture", () => {
  for (const nothing of [null, 7, "x", [], {}]) for (const read of Object.values(readers)) expect(read(nothing)).toBeNull();
  expect(readers.catalog({ kind: "role", name: "x" })).toBeNull();
});

it("lets no address of another host into a link or a picture", () => {
  for (const url of ["javascript:alert(1)", "https://example.org/x", "https://photos.app.goo.gl/a?x=1", "http://photos.app.goo.gl/a"]) {
    expect(isAlbumLink(url)).toBe(false);
    expect(readers.albums({ url, title: "x" })).toBeNull();
  }
  const url = "https://photos.app.goo.gl/MadeUp1";
  expect(readers.albums({ url, cover: "https://example.org/x.png", day: "June" })).toMatchObject({ url, cover: "", day: "" });
});

it("shows only an upload of this site as a picture", () => {
  for (const upload of ["../../cdn-cgi/access/logout", "..", "", "a/b", "a?b", "%2e%2e", "https://example.org/x.png", 7]) {
    expect(readers.memes({ pictures: [{ ...picture, upload, url: "/_kitshn/uploads/x" }] })).toBeNull();
    expect(readers.crew({ name: "Mina", face: { ...picture, upload } })?.face).toBeNull();
  }
  // Whatever address a row holds, the app makes its own from the id.
  const [shown] = readers.memes({ pictures: [{ ...picture, url: "/_kitshn/uploads/../../cdn-cgi/access/logout" }] })!.pictures;
  expect(pictureUrl(shown!)).toBe(`/_kitshn/uploads/${picture.upload}`);
});
