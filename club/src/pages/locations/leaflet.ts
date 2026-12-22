/** The map library with the settings that all maps of the club share. */
import "leaflet/dist/leaflet.css";
import L from "leaflet";

export function createMap(element: HTMLElement, options: L.MapOptions = {}): L.Map {
  const map = L.map(element, { scrollWheelZoom: false, ...options });
  map.attributionControl.setPrefix(false);
  L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
    maxNativeZoom: 19,
    maxZoom: 20,
    attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
  }).addTo(map);
  return map;
}

/** An icon that is one emoji. The text comes from a member, so it goes in as text and never as HTML. */
export function emojiIcon(emoji: string, className: string, size: number, anchor: "center" | "bottom" = "center"): L.DivIcon {
  const element = Object.assign(document.createElement("div"), { className, textContent: emoji });
  return L.divIcon({
    className: "",
    html: element,
    iconSize: [size, size],
    iconAnchor: [size / 2, anchor === "center" ? size / 2 : size],
  });
}

export { L };
