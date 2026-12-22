import { expect, it } from "vitest";
import { isAlbumLink, readers } from "../../src/model/rows";

const picture = { upload: "u1", url: "/_kitshn/uploads/u1", width: 2, height: 1 };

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
  expect(readers.memes({ pictures: [{ ...picture, url: "https://example.org/x.png" }] })).toBeNull();
});
