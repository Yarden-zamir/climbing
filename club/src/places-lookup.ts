/** The two public OpenStreetMap services that the locations page asks. The page works without an answer of either. */
import type { Point } from "./model/places";

const FIND_MS = 10_000;
const found = new Map<string, Promise<Point | null>>();

/** Looks for a place by its name, first in the whole world and then at home. */
export function findPlace(name: string): Promise<Point | null> {
  const known = found.get(name);
  if (known) return known;
  const search = (async () => (await askNominatim(name)) ?? (await askNominatim(`${name} Israel`)))();
  found.set(name, search);
  // A failed request may work the next time. "Not found" stays.
  search.catch(() => found.delete(name));
  return search;
}

async function askNominatim(query: string): Promise<Point | null> {
  const url = `https://nominatim.openstreetmap.org/search?format=json&limit=1&q=${encodeURIComponent(query)}`;
  const response = await fetch(url, { signal: AbortSignal.timeout(FIND_MS) });
  if (!response.ok) throw new Error(`The search for places answered ${response.status}.`);
  const [place] = (await response.json()) as { lat: string; lon: string }[];
  return place ? { lat: Number(place.lat), lng: Number(place.lon) } : null;
}

/** The minutes by car from one point to each of the others, in their order. */
export async function driveMinutes(from: Point, to: readonly Point[]): Promise<(number | undefined)[]> {
  const coordinates = [from, ...to].map(({ lat, lng }) => `${lng},${lat}`).join(";");
  const response = await fetch(`https://router.project-osrm.org/table/v1/driving/${coordinates}?sources=0&annotations=duration`);
  if (!response.ok) throw new Error(`The driving times answered ${response.status}.`);
  const { durations } = (await response.json()) as { durations?: (number | null)[][] };
  return to.map((_point, index) => {
    const seconds = durations?.[0]?.[index + 1];
    return seconds == null ? undefined : seconds / 60;
  });
}
