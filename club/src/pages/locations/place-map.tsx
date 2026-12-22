import { useEffect, useRef, useState } from "react";
import { groupKey, groupMarkers, type Point } from "../../model/places";
import type { Marker } from "../../model/rows";
import { useLeave } from "../../ui/overlay";
import { createMap, emojiIcon, L } from "./leaflet";

type PlaceMapProps = {
  markers: readonly Marker[];
  /** The group of the selected icon: it stands out, and the navigation links go there. */
  selected: string | undefined;
  onSelect: (key: string) => void;
  /** Set while somebody edits: icons can move to another point. */
  onMove?: ((index: number, point: Point) => void) | undefined;
  /** Set while the next tap on the map puts an icon there. */
  onPlace?: ((point: Point) => void) | undefined;
};
/** The map of one place. It starts when it comes near the screen, because the page has one for every place. */
export function PlaceMap(props: PlaceMapProps) {
  const [usable, setUsable] = useState(false);
  const wrapper = useLeave<HTMLDivElement>(() => setUsable(false), usable);
  const near = useNearScreen(wrapper);
  const free = usable || Boolean(props.onPlace) || Boolean(props.onMove);
  return (
    <div className={`place-map ${props.onPlace ? "placing" : ""}`} ref={wrapper} onPointerDown={() => setUsable(true)}>
      {near && <LeafletMap {...props} />}
      {/* A finger on these edges scrolls the page, so nobody gets stuck in a map. A tap frees the whole map. */}
      {!free && <div className="edge top" />}
      {!free && <div className="edge bottom" />}
    </div>
  );
}

function useNearScreen(element: React.RefObject<HTMLElement | null>): boolean {
  const [near, setNear] = useState(false);
  useEffect(() => {
    const observer = new IntersectionObserver(([entry]) => entry?.isIntersecting && setNear(true), { rootMargin: "400px" });
    observer.observe(element.current!);
    return () => observer.disconnect();
  }, []);
  return near;
}

function LeafletMap({ markers, selected, onSelect, onMove, onPlace }: PlaceMapProps) {
  const element = useRef<HTMLDivElement>(null);
  const [map, setMap] = useState<L.Map | null>(null);
  const latest = useRef({ onSelect, onMove, onPlace });
  latest.current = { onSelect, onMove, onPlace };

  useEffect(() => {
    const created = createMap(element.current!);
    created.on("click", ({ latlng: { lat, lng } }) => latest.current.onPlace?.({ lat, lng }));
    const observer = new ResizeObserver(() => created.invalidateSize());
    observer.observe(element.current!);
    showAll(created, markers);
    setMap(created);
    return () => {
      observer.disconnect();
      created.remove();
    };
  }, []);

  // A place without a point gets one when the search by name answers.
  const wasEmpty = useRef(markers.length === 0);
  const editable = Boolean(onMove);
  useEffect(() => {
    if (!map) return;
    if (wasEmpty.current && markers.length > 0) showAll(map, markers);
    wasEmpty.current = markers.length === 0;
    const layer = L.layerGroup().addTo(map);
    for (const { points } of groupMarkers(markers)) L.polyline(points, { color: "#03dac6", weight: 3 }).addTo(layer);
    markers.forEach((marker, index) => {
      const key = groupKey(marker);
      const icon = emojiIcon(marker.emoji, `map-icon ${key === selected ? "selected" : ""}`, 24);
      const pin = L.marker(marker, { icon, draggable: editable, title: marker.label, alt: marker.label || marker.emoji }).addTo(layer);
      if (marker.label) pin.bindTooltip(textNode(marker.label), { direction: "top", offset: [0, -10] });
      pin.on("click", () => latest.current.onSelect(key));
      pin.on("dragend", () => {
        const { lat, lng } = pin.getLatLng();
        latest.current.onMove?.(index, { lat, lng });
      });
    });
    return () => void layer.remove();
  }, [map, markers, selected, editable]);
  return <div className="map" ref={element} />;
}

const HOME: Point = { lat: 31.8, lng: 35 };
function showAll(map: L.Map, markers: readonly Point[]) {
  const [first] = markers;
  if (!first) map.setView(HOME, 6);
  else if (markers.length === 1) map.setView(first, 15);
  else map.fitBounds(L.latLngBounds([...markers]), { padding: [32, 32], maxZoom: 17 });
}

/** Leaflet reads a string as HTML, and the text comes from a member. */
export const textNode = (text: string) => Object.assign(document.createElement("span"), { textContent: text });
