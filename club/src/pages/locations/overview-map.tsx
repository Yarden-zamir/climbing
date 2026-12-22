import { useEffect, useRef, useState } from "react";
import type { ClubLocation } from "../../model/club";
import { homeArea, type Point } from "../../model/places";
import { createMap, emojiIcon, L } from "./leaflet";
import { textNode } from "./place-map";

export type Area = { ids: string[]; text: string };
type OverviewProps = {
  places: ClubLocation[];
  area: Area | null;
  onArea: (area: Area | null) => void;
  /** Where the visitor is, and the places around, once they asked for "Near me". */
  position: Point | null;
  nearest: Point[];
  locating: boolean;
  onLocate: () => void;
};

/** Every place of the club on one map. A pin or a rectangle picks the places that the list shows. */
export function OverviewMap({ places, area, onArea, position, nearest, locating, onLocate }: OverviewProps) {
  const element = useRef<HTMLDivElement>(null);
  const [map, setMap] = useState<L.Map | null>(null);
  const [selecting, setSelecting] = useState(false);
  const [note, setNote] = useState("");
  const pins = places.flatMap((place) => (place.markers[0] ? [{ place, point: place.markers[0] }] : []));

  useEffect(() => {
    const created = createMap(element.current!, { minZoom: 2, maxZoom: 18 });
    let touched = false;
    created.on("movestart", () => (touched ||= created.getContainer().matches(":hover, :active")));
    const home = () => created.fitBounds(L.latLngBounds(homeArea(pins.map((pin) => pin.point))), { padding: [24, 24], maxZoom: 9, animate: false });
    home();
    // The map measures itself once. After a turn of the phone it has another size.
    const observer = new ResizeObserver(() => {
      created.invalidateSize({ animate: false });
      if (!touched) home();
    });
    observer.observe(element.current!);
    setMap(created);
    return () => {
      observer.disconnect();
      created.remove();
    };
  }, []);

  useEffect(() => {
    if (!map) return;
    const layer = L.layerGroup().addTo(map);
    for (const { place, point } of pins) {
      const chosen = area?.ids.includes(place.id);
      const icon = emojiIcon("📍", `overview-pin ${chosen ? "selected" : area ? "dimmed" : ""}`, 22, "bottom");
      const marker = L.marker(point, { icon, riseOnHover: true, title: place.name, alt: place.name }).addTo(layer);
      marker.bindTooltip(textNode(place.name), { direction: "top", offset: [0, -18] });
      marker.on("click", () => onArea(chosen && area!.ids.length === 1 ? null : { ids: [place.id], text: place.name }));
    }
    return () => void layer.remove();
  }, [map, places, area]);

  useEffect(() => {
    if (!map || !position) return;
    const me = L.marker(position, { icon: emojiIcon("", "overview-user", 16), zIndexOffset: 1000, title: "You are here" }).addTo(map);
    map.fitBounds(L.latLngBounds([position, ...nearest]), { padding: [30, 30], maxZoom: 11 });
    return () => void me.remove();
  }, [map, position]);

  useEffect(() => {
    if (!map || !selecting) return;
    return selectArea(map, (bounds) => {
      setSelecting(false);
      const ids = pins.filter(({ point }) => bounds.contains(point)).map(({ place }) => place.id);
      setNote(ids.length ? "" : "No locations in that area");
      onArea(ids.length ? { ids, text: `${ids.length} location${ids.length === 1 ? "" : "s"} in the selected area` } : null);
    });
  }, [map, selecting]);

  const status = selecting ? "Drag a rectangle on the map" : (area?.text ?? (note || (position ? "Sorted by distance from you" : "")));
  return (
    <section className="overview" aria-label="All locations on a map">
      <div className={`map ${selecting ? "selecting" : ""}`} ref={element} />
      <div className="overview-controls">
        <button className="button small" aria-pressed={position !== null} disabled={locating} title="Sort by distance from where you are" onClick={onLocate}>
          📍 {locating ? "Locating…" : "Near me"}
        </button>
        <button
          className="button small"
          aria-pressed={selecting}
          title="Drag a rectangle on the map to keep only the places inside it"
          onClick={() => setSelecting(!selecting)}
        >
          ▭ Select area
        </button>
        {area && <button className="button small" onClick={() => onArea(null)}>✕ Show all</button>}
        <span role="status">{status}</span>
      </div>
    </section>
  );
}

/** Lets a drag draw a rectangle instead of moving the map. Returns how to stop. */
function selectArea(map: L.Map, onDone: (bounds: L.LatLngBounds) => void): () => void {
  const element = map.getContainer();
  const events = new AbortController();
  let rectangle: L.Rectangle | null = null;
  let start: L.LatLng | null = null;
  const at = (event: PointerEvent) => map.mouseEventToLatLng(event);
  const listen = (name: "pointerdown" | "pointermove" | "pointerup", work: (event: PointerEvent) => void) =>
    element.addEventListener(name, work, { signal: events.signal });
  listen("pointerdown", (event) => {
    if (event.button) return;
    event.preventDefault();
    element.setPointerCapture(event.pointerId);
    start = at(event);
    rectangle = L.rectangle(L.latLngBounds(start, start), { color: "#03dac6", weight: 2, fillOpacity: 0.15 }).addTo(map);
  });
  listen("pointermove", (event) => start && rectangle?.setBounds(L.latLngBounds(start, at(event))));
  listen("pointerup", (event) => start && onDone(L.latLngBounds(start, at(event))));
  map.dragging.disable();
  map.touchZoom.disable();
  return () => {
    events.abort();
    rectangle?.remove();
    map.dragging.enable();
    map.touchZoom.enable();
  };
}
