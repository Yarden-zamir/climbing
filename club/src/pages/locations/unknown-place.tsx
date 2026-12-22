import { useEffect, useState } from "react";
import { addLocation } from "../../actions";
import { nameProblem } from "../../model/club";
import { groupKey, type Point } from "../../model/places";
import { findPlace } from "../../places-lookup";
import { links } from "../../router";
import { useWork } from "../../ui/form";
import { Problem } from "../../ui/problem";
import { toast } from "../../ui/toast";
import { PARKING } from "./location-card";
import { NavigationButtons } from "./navigation-buttons";
import { PlaceMap } from "./place-map";

type UnknownPlaceProps = {
  name: string;
  /** The names of the places in the club: a search finds less than what counts as the same name. */
  known: string[];
  mayAdd: boolean;
  /** Runs the work for a member, and asks a guest to sign in. */
  onAdd: (work: () => void) => () => void;
  onAdded: () => void;
};
/** A search without a result in the club: shows where the place is, and offers to add it. */
export function UnknownPlace({ name, known, mayAdd, onAdd, onAdded }: UnknownPlaceProps) {
  const point = useSearchedPoint(name);
  const { busy, problem, run } = useWork();
  if (point === undefined) return <section className="location"><h2>🔎 Searching for “{name}”…</h2></section>;
  const markers = point ? [{ ...PARKING, ...point }] : [];
  const add = () =>
    run(async () => {
      const wrong = nameProblem(name, known);
      if (wrong) throw new Error(wrong);
      await addLocation({ name, markers });
      toast(`${name} added`, { tone: "success" });
      onAdded();
    });
  return (
    <section className="location" aria-label={`Explore ${name}`}>
      <header>
        <h2>🔎 Explore “{name}”</h2>
        <button className="button primary" disabled={busy} onClick={onAdd(add)}>{mayAdd ? "➕ Add Location" : "Sign in to add"}</button>
      </header>
      <Problem error={problem} />
      {point ? <PlaceMap markers={markers} selected={groupKey(PARKING)} onSelect={() => {}} /> : <p>No place with this name is on the map.</p>}
      <NavigationButtons name={name} point={point} page={links.locationSearch(name)} />
    </section>
  );
}

const TYPING_MS = 600;
/** undefined while the search runs, null without a result. */
function useSearchedPoint(name: string): Point | null | undefined {
  const [point, setPoint] = useState<Point | null>();
  useEffect(() => {
    const timer = setTimeout(() => findPlace(name).then(setPoint, () => setPoint(null)), TYPING_MS);
    return () => clearTimeout(timer);
  }, [name]);
  return point;
}
