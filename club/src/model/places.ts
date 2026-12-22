/** Places on a map: their icons, how far they are and the links to navigation apps. Pure functions. */
import type { Marker } from "./rows";

export type Point = { lat: number; lng: number };

// ── The icons of one place ──────────────────────────────────────────────────

/** Icons with the same emoji and text belong together: the map draws a line through their points. */
export type MarkerGroup = { key: string; emoji: string; label: string; points: Point[] };
export const groupKey = ({ emoji, label }: Pick<Marker, "emoji" | "label">) => `${emoji}|${label}`;

export function groupMarkers(markers: readonly Marker[]): MarkerGroup[] {
  const groups = new Map<string, MarkerGroup>();
  for (const { emoji, label, lat, lng } of markers) {
    const key = groupKey({ emoji, label });
    const group = groups.get(key) ?? { key, emoji, label, points: [] };
    group.points.push({ lat, lng });
    groups.set(key, group);
  }
  return [...groups.values()];
}
export const ungroup = (groups: readonly MarkerGroup[]): Marker[] =>
  groups.flatMap(({ emoji, label, points }) => points.map((point) => ({ emoji, label, ...point })));

/** Adds a point to the group of its icon, or a new group at the end. */
export const addMarker = (markers: readonly Marker[], marker: Marker) => ungroup(groupMarkers([...markers, marker]));

/** Moves a group to another place in the list. The first group is where the place is. */
export function moveGroup(markers: readonly Marker[], from: number, to: number): Marker[] {
  const groups = groupMarkers(markers);
  groups.splice(to, 0, ...groups.splice(from, 1));
  return ungroup(groups);
}

// ── Distances ───────────────────────────────────────────────────────────────

const EARTH_KM = 6371;
export function distanceKm(a: Point, b: Point): number {
  const radians = (degrees: number) => (degrees * Math.PI) / 180;
  const half = (from: number, to: number) => Math.sin(radians(to - from) / 2) ** 2;
  const h = half(a.lat, b.lat) + Math.cos(radians(a.lat)) * Math.cos(radians(b.lat)) * half(a.lng, b.lng);
  return EARTH_KM * 2 * Math.asin(Math.sqrt(h));
}

/** `12 km · ~25 min drive`, or without the drive while nobody knows it. */
export function travelText(km: number, minutes: number | undefined): string {
  const distance = km < 10 ? `${km.toFixed(1)} km` : `${Math.round(km)} km`;
  if (minutes === undefined) return distance;
  return `${distance} · ${minutes >= 90 ? `~${(minutes / 60).toFixed(1)} h` : `~${Math.round(minutes)} min`} drive`;
}

const HOME_KM = 400;
/** The points around the middle of all of them. One trip abroad does not make the first view show half the world. */
export function homeArea<P extends Point>(points: readonly P[]): P[] {
  const middle = (values: number[]) => values.sort((a, b) => a - b)[Math.floor(values.length / 2)] ?? 0;
  const center = { lat: middle(points.map((point) => point.lat)), lng: middle(points.map((point) => point.lng)) };
  const near = points.filter((point) => distanceKm(point, center) <= HOME_KM);
  return near.length ? near : [...points];
}

// ── Links ───────────────────────────────────────────────────────────────────

/** The apps that can bring somebody to a point. Without a point they search for the name. */
export function navigationLinks(name: string, point: Point | null, language: string) {
  const place = encodeURIComponent(name);
  const at = point && `${point.lat},${point.lng}`;
  return [
    { app: "Google Maps", icon: "google-maps", url: `https://www.google.com/maps/search/?api=1&query=${at ?? place}` },
    { app: "Apple Maps", icon: "apple-maps", url: `https://maps.apple.com/?${at ? `ll=${at}&` : ""}q=${place}` },
    { app: "Waze", icon: "waze", url: `https://waze.com/ul?${at ? `ll=${at}` : `q=${place}`}&navigate=yes` },
    {
      app: "Moovit",
      icon: "moovit",
      url: `https://moovitapp.com/tripplan/?to=${place}${point ? `&tll=${point.lat}_${point.lng}` : ""}&lang=${language}`,
    },
  ];
}
