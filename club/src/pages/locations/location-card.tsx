import { useEffect, useRef, useState } from "react";
import { mayChange } from "../../model/access";
import type { Club, ClubLocation } from "../../model/club";
import { groupKey, type Point } from "../../model/places";
import type { Attribute, Marker } from "../../model/rows";
import { findPlace } from "../../places-lookup";
import { Link, links, navigate, useRoute, withParams } from "../../router";
import { useVisitor } from "../../visitor";
import { AlbumStrip } from "./album-strip";
import { DeleteDialog } from "./delete-dialog";
import { LocationEditor } from "./location-editor";
import { NavigationButtons } from "./navigation-buttons";
import { PlaceMap } from "./place-map";

export const PARKING = { emoji: "🅿️", label: "Parking" };

type LocationCardProps = { club: Club; place: ClubLocation; travel: string; selected: boolean };
export function LocationCard({ club, place, travel, selected }: LocationCardProps) {
  const visitor = useVisitor();
  const [mode, setMode] = useState<"show" | "edit" | "delete">("show");
  const card = useRef<HTMLElement>(null);
  useEffect(() => {
    if (selected) card.current?.scrollIntoView({ block: "start", behavior: "smooth" });
  }, [selected]);
  const select = () => {
    if (!selected) navigate(withParams({ highlight: place.name, selected_map_icon: null }), { replace: true });
  };
  if (mode === "edit") return <LocationEditor club={club} place={place} onClose={() => setMode("show")} />;
  const { name, albums, description, approach, attributes } = place;
  return (
    <section ref={card} className={`location ${selected ? "selected" : ""}`} aria-label={name} onClick={select}>
      <header>
        <h2><span aria-hidden>📍</span> <span dir="auto">{name}</span></h2>
        <div className="location-actions">
          <Link className="button small" href={links.albumsAt(name)}>{albums.length} album{albums.length === 1 ? "" : "s"}</Link>
          {mayChange(visitor, place) && (
            <>
              <button className="button small" onClick={() => setMode("edit")}>Edit</button>
              <button className="button small" onClick={() => setMode("delete")}>Delete</button>
            </>
          )}
        </div>
      </header>
      {travel && <p className="travel">{travel}</p>}
      <div className="location-body">
        <div className="map-column">
          <PlaceView place={place} selected={selected} />
          <div className="text-box">
            <h3>Approach</h3>
            <p dir="auto">{approach || `No approach info yet for ${name}. Add a note when you tag albums here.`}</p>
          </div>
        </div>
        <div className="location-info">
          <p className="text-box" dir="auto">{description || `No description yet for ${name}.`}</p>
          <AlbumStrip albums={albums} />
          <Attributes attributes={attributes} />
        </div>
      </div>
      {mode === "delete" && <DeleteDialog club={club} place={place} onClose={() => setMode("show")} />}
    </section>
  );
}

const Attributes = ({ attributes }: { attributes: Attribute[] }) => (
  <ul className="attributes">
    {attributes.map(({ key, value }) => <li key={key}>{key}{value && <b>{value}</b>}</li>)}
  </ul>
);

/** The map of a place with the links that lead there. The address of the page keeps the icon that somebody picked. */
function PlaceView({ place, selected }: { place: ClubLocation; selected: boolean }) {
  const { search } = useRoute();
  const guess = useGuessedPoint(place);
  const markers: Marker[] = place.markers.length ? place.markers : guess ? [{ ...PARKING, ...guess }] : [];
  const wanted = selected ? search.get("selected_map_icon") : null;
  const current = markers.find((marker) => wanted && (marker.label === wanted || marker.emoji === wanted)) ?? markers[0];
  const select = (key: string) => {
    const marker = markers.find((each) => groupKey(each) === key)!;
    navigate(withParams({ highlight: place.name, selected_map_icon: marker.label || marker.emoji }), { replace: true });
  };
  return (
    <>
      <PlaceMap markers={markers} selected={current && groupKey(current)} onSelect={select} />
      <NavigationButtons name={place.name} point={current ?? null} />
    </>
  );
}

/** A place that nobody put on the map yet: the public search may know its name. Nothing gets stored. */
export function useGuessedPoint({ name, markers }: { name: string; markers: readonly Marker[] }): Point | null {
  const [point, setPoint] = useState<Point | null>(null);
  const unknown = markers.length === 0;
  useEffect(() => {
    if (unknown) findPlace(name).then(setPoint, console.warn);
  }, [name, unknown]);
  return point;
}
