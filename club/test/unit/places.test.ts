import { describe, expect, it } from "vitest";
import { distanceKm, groupMarkers, homeArea, moveGroup, navigationLinks, travelText, ungroup } from "../../src/model/places";

const at = (emoji: string, lat: number) => ({ emoji, label: "", lat, lng: 35 });

describe("the icons of a place", () => {
  it("keeps the points of one icon together, in the order of the first of each", () => {
    const markers = ungroup(groupMarkers([at("🅿️", 1), at("🧗", 2), at("📷", 3), at("🅿️", 4)]));
    expect(markers.map((marker) => marker.lat)).toEqual([1, 4, 2, 3]);
    expect(groupMarkers(markers).map((group) => group.points.length)).toEqual([2, 1, 1]);
  });
  it("moves an icon with all of its points", () => {
    expect(moveGroup([at("🅿️", 1), at("🅿️", 2), at("🧗", 3)], 1, 0).map((marker) => marker.lat)).toEqual([3, 1, 2]);
  });
});

describe("distances", () => {
  it("measures and words them", () => {
    expect(distanceKm({ lat: 32, lng: 35 }, { lat: 33, lng: 35 })).toBeCloseTo(111.2, 1);
    expect([travelText(4.26, undefined), travelText(42.4, 38.2), travelText(180, 120)]).toEqual(["4.3 km", "42 km · ~38 min drive", "180 km · ~2.0 h drive"]);
  });
  it("starts the map at home, whatever a trip abroad adds", () => {
    const home = [32, 32.5, 33].map((lat) => ({ lat, lng: 35 }));
    expect(homeArea([...home, { lat: 48, lng: 2 }])).toEqual(home);
    expect(homeArea([])).toEqual([]);
  });
});

it("links to a point, or searches for the name", () => {
  const urls = (point: { lat: number; lng: number } | null) => navigationLinks("Juniper Cove", point, "en").map((link) => link.url);
  expect(urls({ lat: 1.5, lng: 2 })).toEqual([
    "https://www.google.com/maps/search/?api=1&query=1.5,2",
    "https://maps.apple.com/?ll=1.5,2&q=Juniper%20Cove",
    "https://waze.com/ul?ll=1.5,2&navigate=yes",
    "https://moovitapp.com/tripplan/?to=Juniper%20Cove&tll=1.5_2&lang=en",
  ]);
  for (const url of urls(null)) expect(url).toContain("Juniper%20Cove");
});
