import { useEffect, useMemo, useState } from "react";
import { useMemberAction } from "../../account/sign-in";
import { sameName, type Club, type ClubLocation } from "../../model/club";
import { distanceKm, travelText, type Point } from "../../model/places";
import { driveMinutes } from "../../places-lookup";
import { navigate, useRoute, withParams } from "../../router";
import { Fab, Fabs, Panel } from "../../ui/overlay";
import { toast } from "../../ui/toast";
import { useVisitor } from "../../visitor";
import { DeleteDialog } from "./delete-dialog";
import { LocationCard } from "./location-card";
import { LocationEditor } from "./location-editor";
import { OverviewMap, type Area } from "./overview-map";
import { UnknownPlace } from "./unknown-place";

const slug = (name: string) => name.toLowerCase().replace(/[^a-z0-9]+/g, "-");

export function LocationsPage({ club }: { club: Club }) {
  const { search } = useRoute();
  const memberAction = useMemberAction();
  const visitor = useVisitor();
  const [searching, setSearching] = useState(false);
  const [area, setArea] = useState<Area | null>(null);
  // As they were when somebody opened the form. The page keeps the forms, so none goes away with its card.
  const [edited, setEdited] = useState<ClubLocation[]>([]);
  const [deleting, setDeleting] = useState<ClubLocation | null>(null);
  const near = useNearMe(club.locations);
  const query = search.get("q")?.trim() ?? "";
  const highlight = search.get("highlight");
  useOldAnchor(club.locations);

  const shown = useMemo(() => {
    const words = query.toLowerCase();
    const found = club.locations.filter(
      (place) =>
        (!area || area.ids.includes(place.id)) &&
        (place.name.toLowerCase().includes(words) || place.description.toLowerCase().includes(words)),
    );
    // The club sorts by the number of albums. The sort is stable, so places without a point keep that order at the end.
    return near.position ? found.sort((a, b) => (near.km.get(a.id) ?? Infinity) - (near.km.get(b.id) ?? Infinity)) : found;
  }, [club, query, area, near]);

  const elsewhere = edited.filter((place) => !shown.some(({ id }) => id === place.id));
  return (
    <div className="locations">
      {club.locations.some((place) => place.markers.length > 0) && (
        <OverviewMap
          places={club.locations}
          area={area}
          onArea={setArea}
          position={near.position}
          nearest={near.nearest}
          locating={near.locating}
          onLocate={near.locate}
        />
      )}
      {(query || area) && <p className="locations-count" role="status">🔎 {shown.length} of {club.locations.length} locations</p>}
      {[...elsewhere, ...shown].map((place) => {
        const open = edited.find(({ id }) => id === place.id);
        const close = () => setEdited((before) => before.filter((each) => each !== open));
        return open ? (
          <LocationEditor key={place.id} club={club} place={open} onClose={close} />
        ) : (
          <LocationCard
            key={place.id}
            place={place}
            travel={near.km.has(place.id) ? travelText(near.km.get(place.id)!, near.minutes.get(place.id)) : ""}
            selected={highlight !== null && sameName(highlight, place.name)}
            onEdit={() => setEdited([...edited, place])}
            onDelete={() => setDeleting(place)}
          />
        );
      })}
      {deleting && <DeleteDialog club={club} place={deleting} onClose={() => setDeleting(null)} />}
      {club.locations.length === 0 && !query && <p className="empty">No locations yet. Locations will appear as albums are tagged.</p>}
      {query && shown.length === 0 && !area && (
        <UnknownPlace
          key={query}
          name={query}
          known={club.locations.map((place) => place.name)}
          mayAdd={visitor.canUse}
          onAdd={(add) => memberAction(add)}
          onAdded={() => navigate(withParams({ q: null, highlight: query }), { replace: true })}
        />
      )}
      <Fabs><Fab tone="find" icon="🔎" label="Search locations" active={searching} onClick={() => setSearching(!searching)} /></Fabs>
      {searching && <SearchPanel query={query} onClose={() => setSearching(false)} />}
    </div>
  );
}

function SearchPanel({ query, onClose }: { query: string; onClose: () => void }) {
  const [text, setText] = useState(query);
  const search = (next: string) => {
    setText(next); // The address keeps no space at the end, and somebody may still be typing.
    navigate(withParams({ q: next, highlight: null }), { replace: true });
  };
  return (
    <Panel
      title="Search locations"
      onClose={onClose}
      footer={
        <>
          <button className="button" onClick={() => search("")}>Clear</button>
          <button className="button primary" onClick={onClose}>Done</button>
        </>
      }
    >
      <input
        type="search"
        aria-label="Search locations"
        placeholder="Name or description"
        autoFocus
        value={text}
        onChange={(event) => search(event.target.value)}
        onKeyDown={(event) => event.key === "Enter" && onClose()}
      />
    </Panel>
  );
}

/** Old links name a place after the `#`. */
function useOldAnchor(places: ClubLocation[]) {
  useEffect(() => {
    const id = location.hash.slice(1);
    const place = id && places.find((each) => slug(each.name) === id);
    if (place) navigate(withParams({ highlight: place.name }), { replace: true });
  }, []);
}

const NEAREST = 5;
const DRIVE_KM = 1500;
type NearMe = { position: Point | null; km: Map<string, number>; minutes: Map<string, number> };

/** Distances from where the visitor is, after they asked for them. The driving times come later, or not at all. */
function useNearMe(places: ClubLocation[]) {
  const [state, setState] = useState<NearMe>({ position: null, km: new Map(), minutes: new Map() });
  const [locating, setLocating] = useState(false);
  const pointed = places.flatMap(({ id, markers: [point] }) => (point ? [{ id, point }] : []));
  const byDistance = [...pointed].sort((a, b) => (state.km.get(a.id) ?? 0) - (state.km.get(b.id) ?? 0));

  const show = async ({ coords }: GeolocationPosition) => {
    setLocating(false);
    const position = { lat: coords.latitude, lng: coords.longitude };
    const km = new Map(pointed.map(({ id, point }) => [id, distanceKm(position, point)]));
    setState({ position, km, minutes: new Map() });
    const reachable = pointed.filter(({ id }) => km.get(id)! <= DRIVE_KM);
    if (reachable.length === 0) return;
    try {
      const times = await driveMinutes(position, reachable.map(({ point }) => point));
      setState({ position, km, minutes: new Map(reachable.flatMap(({ id }, i) => (times[i] === undefined ? [] : [[id, times[i]]]))) });
    } catch (error) {
      console.warn("There are no driving times.", error);
    }
  };
  const locate = () => {
    if (!navigator.geolocation) return toast("Your browser does not share location", { tone: "error" });
    setLocating(true);
    const fail = ({ code, PERMISSION_DENIED }: GeolocationPositionError) => {
      setLocating(false);
      toast(code === PERMISSION_DENIED ? "Location access was denied" : "Could not get your location", { tone: "error" });
    };
    navigator.geolocation.getCurrentPosition(show, fail, { timeout: 10_000, maximumAge: 5 * 60_000 });
  };
  return { ...state, locating, locate, nearest: byDistance.slice(0, NEAREST).map(({ point }) => point) };
}
